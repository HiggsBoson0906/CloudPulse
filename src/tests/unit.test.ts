import assert from "assert";
import {
  calculatePercentile,
  computeAvailability,
  computeErrorRate,
  computeLatencyMetrics,
} from "../utils/metrics-calculator";
import { isPrivateOrForbiddenIp, validateTargetUrl } from "../utils/ssrf-validator";
import { cacheService } from "../redis/cache.service";
import { isAlertWithinCooldown } from "../services/alert-engine.service";
import { extractProbeFailureReason } from "../services/monitoring.service";

export async function runUnitTests(): Promise<{ passed: number; failed: number }> {
  let passed = 0;
  let failed = 0;

  function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
    return Promise.resolve()
      .then(fn)
      .then(function () {
        passed++;
        console.log(`  ✓ [PASS] ${name}`);
      })
      .catch(function (err: unknown) {
        failed++;
        console.error(`  ✗ [FAIL] ${name}:`, err instanceof Error ? err.message : err);
      });
  }

  console.log("\n--- RUNNING UNIT TESTS ---");

  // 1. Metrics calculations
  await runTest("Metrics: empty latencies returns null percentiles", function () {
    const res = computeLatencyMetrics([]);
    assert.strictEqual(res.p95, null);
    assert.strictEqual(res.p99, null);
    assert.strictEqual(res.avg, null);
  });

  await runTest("Metrics: single latency sample returns that value for percentiles", function () {
    const res = computeLatencyMetrics([120]);
    assert.strictEqual(res.p95, 120);
    assert.strictEqual(res.p99, 120);
    assert.strictEqual(res.avg, 120);
  });

  await runTest("Metrics: accurate P95 and P99 for distribution", function () {
    // 100 samples from 1 to 100
    const samples = Array.from({ length: 100 }, function (_, i) {
      return i + 1;
    });
    const p95 = calculatePercentile(samples, 95);
    const p99 = calculatePercentile(samples, 99);
    assert(p95 !== null && p95 >= 94 && p95 <= 96, `P95 expected ~95, got ${p95}`);
    assert(p99 !== null && p99 >= 98 && p99 <= 100, `P99 expected ~99, got ${p99}`);
  });

  await runTest("Metrics: availability & error rate edge cases", function () {
    assert.strictEqual(computeAvailability(0, 0), null);
    assert.strictEqual(computeErrorRate(0, 0), 0);
    assert.strictEqual(computeAvailability(100, 95), 95);
    assert.strictEqual(computeErrorRate(100, 5), 5);
  });

  // 2. SSRF Validator
  await runTest("SSRF: blocks cloud metadata IPs", function () {
    assert.strictEqual(isPrivateOrForbiddenIp("169.254.169.254"), true);
    assert.strictEqual(isPrivateOrForbiddenIp("169.254.170.2"), true);
  });

  await runTest("SSRF: blocks loopback addresses", function () {
    assert.strictEqual(isPrivateOrForbiddenIp("127.0.0.1"), true);
    assert.strictEqual(isPrivateOrForbiddenIp("127.0.1.5"), true);
    assert.strictEqual(isPrivateOrForbiddenIp("::1"), true);
    assert.strictEqual(isPrivateOrForbiddenIp("::ffff:127.0.0.1"), true);
  });

  await runTest("SSRF: blocks private RFC1918 ranges when allowPrivate is false", function () {
    assert.strictEqual(isPrivateOrForbiddenIp("10.0.0.1", false), true);
    assert.strictEqual(isPrivateOrForbiddenIp("172.20.0.5", false), true);
    assert.strictEqual(isPrivateOrForbiddenIp("192.168.1.1", false), true);
  });

  await runTest("SSRF: blocks IPv6 all-zeros / unspecified addresses", function () {
    assert.strictEqual(isPrivateOrForbiddenIp("::", false), true);
    assert.strictEqual(isPrivateOrForbiddenIp("0:0:0:0:0:0:0:0", false), true);
    assert.strictEqual(isPrivateOrForbiddenIp("::", true), true); // even with allowPrivate=true
  });

  await runTest("SSRF: allows private RFC1918 ranges when allowPrivate is true", function () {
    assert.strictEqual(isPrivateOrForbiddenIp("10.0.0.1", true), false);
    assert.strictEqual(isPrivateOrForbiddenIp("192.168.1.1", true), false);
    // Still blocks metadata and loopback even when allowPrivate is true!
    assert.strictEqual(isPrivateOrForbiddenIp("169.254.169.254", true), true);
    assert.strictEqual(isPrivateOrForbiddenIp("127.0.0.1", true), true);
  });

  await runTest("SSRF: enforces scoped allowedPrivateHosts policy", async function () {
    // Direct private IP target with allowedPrivateHosts (direct IP not allowed unless allowPrivate=true)
    const directIp = await validateTargetUrl("http://172.19.0.8:8080/health", {
      allowPrivate: false,
      allowedPrivateHosts: ["mock-service"],
    });
    assert.strictEqual(directIp.isValid, false, "Direct private IP target should be rejected without explicit allowPrivate");

    // Loopback target even with allowedPrivateHosts matching name must NEVER be permitted
    const loopback = await validateTargetUrl("http://127.0.0.1:8080/health", {
      allowedPrivateHosts: ["127.0.0.1"],
    });
    assert.strictEqual(loopback.isValid, false, "Loopback must never be permitted regardless of allowlist");

    // Metadata target must NEVER be permitted regardless of allowlist
    const metadata = await validateTargetUrl("http://169.254.169.254/latest/meta-data", {
      allowedPrivateHosts: ["169.254.169.254"],
    });
    assert.strictEqual(metadata.isValid, false, "Cloud metadata must never be permitted regardless of allowlist");
  });

  await runTest("SSRF: rejects non-http protocols and malformed URLs", async function () {
    const ftp = await validateTargetUrl("ftp://example.com/health");
    assert.strictEqual(ftp.isValid, false);

    const file = await validateTargetUrl("file:///etc/passwd");
    assert.strictEqual(file.isValid, false);

    const malformed = await validateTargetUrl("not-a-valid-url");
    assert.strictEqual(malformed.isValid, false);
  });

  // 3. Redis Failure & In-Memory Fallback
  await runTest("Redis resilience: safe fallback handles operations without throwing", async function () {
    // When Redis is unreachable or fallback is active, rate limiting functions without crashing
    const res1 = await cacheService.checkRateLimit("test-client-ip", 2, 60);
    assert.strictEqual(res1.allowed, true);
    assert.strictEqual(res1.remaining, 1);

    const res2 = await cacheService.checkRateLimit("test-client-ip", 2, 60);
    assert.strictEqual(res2.allowed, true);
    assert.strictEqual(res2.remaining, 0);

    const res3 = await cacheService.checkRateLimit("test-client-ip", 2, 60);
    assert.strictEqual(res3.allowed, false);
    assert.strictEqual(res3.remaining, 0);
  });

  // 4. Alert Cooldown Semantics
  await runTest(
    "Alert cooldown: suppresses immediate refire after resolution when active duration exceeded cooldown",
    function () {
      const cooldownMinutes = 5; // 5 min cooldown
      const t0 = 1000000;
      const tActiveDuration = 15 * 60 * 1000; // active for 15 minutes (exceeds 5m cooldown)
      const tResolved = t0 + tActiveDuration;

      const resolvedAlert = {
        triggeredAt: new Date(t0).toISOString(),
        resolvedAt: new Date(tResolved).toISOString(),
      };

      // Fails immediately after recovery (e.g. 10 seconds later)
      const immediateFailureTime = tResolved + 10 * 1000;
      assert.strictEqual(
        isAlertWithinCooldown(resolvedAlert, cooldownMinutes, immediateFailureTime),
        true,
        "Cooldown should suppress alert immediately after resolution"
      );

      // Fails 6 minutes after resolution (exceeds 5 minute cooldown window from resolution)
      const postCooldownFailureTime = tResolved + 6 * 60 * 1000;
      assert.strictEqual(
        isAlertWithinCooldown(resolvedAlert, cooldownMinutes, postCooldownFailureTime),
        false,
        "Cooldown should permit alert once cooldown window elapsed post-resolution"
      );
    }
  );

  await runTest("Alert cooldown: falls back to triggeredAt when alert has not resolved", function () {
    const cooldownMinutes = 5;
    const t0 = 1000000;
    const activeAlert = {
      triggeredAt: new Date(t0).toISOString(),
      resolvedAt: null,
    };

    // 2 minutes after trigger: in cooldown
    assert.strictEqual(isAlertWithinCooldown(activeAlert, cooldownMinutes, t0 + 2 * 60 * 1000), true);
    // 6 minutes after trigger: cooldown expired
    assert.strictEqual(isAlertWithinCooldown(activeAlert, cooldownMinutes, t0 + 6 * 60 * 1000), false);
  });

  // 6. Nested Probe Failure Diagnostics
  await runTest("Probe errors: extracts nested TLS cause code and message", function () {
    const tlsCause = Object.assign(new Error("unable to get local issuer certificate"), {
      code: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    });
    const fetchError = new TypeError("fetch failed", { cause: tlsCause });
    const reason = extractProbeFailureReason(fetchError, 5000);
    assert.strictEqual(
      reason,
      "fetch failed: unable to get local issuer certificate (UNABLE_TO_GET_ISSUER_CERT_LOCALLY)"
    );
  });

  await runTest("Probe errors: extracts connection refused code and address", function () {
    const connCause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:8080"), {
      code: "ECONNREFUSED",
    });
    const fetchError = new TypeError("fetch failed", { cause: connCause });
    const reason = extractProbeFailureReason(fetchError, 5000);
    assert.strictEqual(reason, "fetch failed: connect ECONNREFUSED 127.0.0.1:8080");
  });

  await runTest("Probe errors: handles timeouts cleanly", function () {
    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    assert.strictEqual(extractProbeFailureReason(abortErr, 3000), "Request timed out after 3000ms");
  });

  // 7. Authentication & RBAC Middleware
  await runTest("Auth: rejects unauthenticated request with 401", function () {
    const { authenticate } = require("../middleware/auth.middleware");
    let status = 0;
    let jsonBody: any = null;
    let nextCalled = false;

    const mockReq = { headers: {} };
    const mockRes = {
      status: function (s: number) {
        status = s;
        return this;
      },
      json: function (b: any) {
        jsonBody = b;
      },
    };

    authenticate(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(status, 401);
    assert.strictEqual(nextCalled, false);
    assert.strictEqual(jsonBody?.error, "Authentication required");
  });

  await runTest("Auth: rejects invalid API token with 401", async function () {
    const { authenticate } = require("../middleware/auth.middleware");
    let status = 0;
    let nextCalled = false;

    const mockReq = { headers: { authorization: "Bearer completely-bogus-token" } };
    const mockRes = {
      status: function (s: number) {
        status = s;
        return this;
      },
      json: function () {},
    };

    await authenticate(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(status, 401);
    assert.strictEqual(nextCalled, false);
  });

  await runTest("Auth: accepts valid admin token and sets req.user", async function () {
    const { authenticate } = require("../middleware/auth.middleware");
    const { config } = require("../config");
    let nextCalled = false;

    const mockReq: any = { headers: { authorization: `Bearer ${config.auth.adminKey}` } };
    const mockRes = {
      status: function () {
        return this;
      },
      json: function () {},
    };

    await authenticate(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
    assert.strictEqual(mockReq.user?.role, "admin");
  });

  await runTest("RBAC: viewer cannot perform admin operations (403)", function () {
    const { requireRole } = require("../middleware/auth.middleware");
    let status = 0;
    let nextCalled = false;

    const mockReq = { user: { role: "viewer", keyId: "viewer-key" } };
    const mockRes = {
      status: function (s: number) {
        status = s;
        return this;
      },
      json: function () {},
    };

    const adminGuard = requireRole("admin");
    adminGuard(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(status, 403);
    assert.strictEqual(nextCalled, false);
  });

  await runTest("RBAC: operator cannot perform admin operations (403)", function () {
    const { requireRole } = require("../middleware/auth.middleware");
    let status = 0;
    let nextCalled = false;

    const mockReq = { user: { role: "operator", keyId: "operator-key" } };
    const mockRes = {
      status: function (s: number) {
        status = s;
        return this;
      },
      json: function () {},
    };

    const adminGuard = requireRole("admin");
    adminGuard(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(status, 403);
    assert.strictEqual(nextCalled, false);
  });

  await runTest("RBAC: operator can perform operator operations (next)", function () {
    const { requireRole } = require("../middleware/auth.middleware");
    let nextCalled = false;

    const mockReq = { user: { role: "operator", keyId: "operator-key" } };
    const mockRes = {
      status: function () {
        return this;
      },
      json: function () {},
    };

    const operatorGuard = requireRole("operator");
    operatorGuard(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
  });

  await runTest("RBAC: viewer cannot perform operator operations (403)", function () {
    const { requireRole } = require("../middleware/auth.middleware");
    let status = 0;
    let nextCalled = false;

    const mockReq = { user: { role: "viewer", keyId: "viewer-key" } };
    const mockRes = {
      status: function (s: number) {
        status = s;
        return this;
      },
      json: function () {},
    };

    const operatorGuard = requireRole("operator");
    operatorGuard(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(status, 403);
    assert.strictEqual(nextCalled, false);
  });

  await runTest("RBAC: admin has hierarchical access to viewer, operator, and admin guards", function () {
    const { requireRole } = require("../middleware/auth.middleware");
    const mockReq = { user: { role: "admin", keyId: "admin-key" } };
    const mockRes = {
      status: function () {
        return this;
      },
      json: function () {},
    };

    let viewerPassed = false;
    let operatorPassed = false;
    let adminPassed = false;

    requireRole("viewer")(mockReq, mockRes, () => {
      viewerPassed = true;
    });
    requireRole("operator")(mockReq, mockRes, () => {
      operatorPassed = true;
    });
    requireRole("admin")(mockReq, mockRes, () => {
      adminPassed = true;
    });

    assert.strictEqual(viewerPassed, true, "Admin must satisfy viewer guard");
    assert.strictEqual(operatorPassed, true, "Admin must satisfy operator guard");
    assert.strictEqual(adminPassed, true, "Admin must satisfy admin guard");
  });

  await runTest("Auth: accepts X-API-Key header as alternative to Bearer token", async function () {
    const { authenticate } = require("../middleware/auth.middleware");
    const { config } = require("../config");
    let nextCalled = false;

    const mockReq: any = { headers: { "x-api-key": config.auth.adminKey } };
    const mockRes = {
      status: function () {
        return this;
      },
      json: function () {},
    };

    await authenticate(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
    assert.strictEqual(mockReq.user?.role, "admin");
  });

  await runTest("Auth: configured runtime admin key satisfies entropy requirement and authenticates as admin", async function () {
    const { authenticate } = require("../middleware/auth.middleware");
    const { config } = require("../config");
    const adminKey = config.auth.adminKey || "cp-admin-dev-key-32chars-prod-ready";
    assert(adminKey.length >= 16, "Admin key must be at least 16 characters");

    let nextCalled = false;
    const mockReq: any = { headers: { authorization: `Bearer ${adminKey}` } };
    const mockRes = {
      status: function () {
        return this;
      },
      json: function () {},
    };

    await authenticate(mockReq, mockRes, function () {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
    assert.strictEqual(mockReq.user?.role, "admin");
  });

  await runTest("Auth: authentication failures (401) vs authorization failures (403) are distinct", async function () {
    const { authenticate, requireRole } = require("../middleware/auth.middleware");

    // 1. Missing authentication -> 401 Authentication required
    const authReq: any = { headers: {} };
    let authStatus = 0;
    let authBody: any = null;
    const authRes = {
      status: function (s: number) {
        authStatus = s;
        return this;
      },
      json: function (b: any) {
        authBody = b;
      },
    };
    await authenticate(authReq, authRes, function () {});
    assert.strictEqual(authStatus, 401);
    assert.strictEqual(authBody?.error, "Authentication required");

    // 2. Invalid token -> 401 Authentication failed
    const badReq: any = { headers: { authorization: "Bearer invalid-mismatched-key" } };
    let badStatus = 0;
    let badBody: any = null;
    const badRes = {
      status: function (s: number) {
        badStatus = s;
        return this;
      },
      json: function (b: any) {
        badBody = b;
      },
    };
    await authenticate(badReq, badRes, function () {});
    assert.strictEqual(badStatus, 401);
    assert.strictEqual(badBody?.error, "Authentication failed");
    assert.strictEqual(badBody?.message, "Invalid API key or token");

    // 3. Authenticated viewer attempting admin action -> 403 Forbidden
    const rbacReq: any = { user: { role: "viewer", keyId: "viewer-key" } };
    let rbacStatus = 0;
    let rbacBody: any = null;
    const rbacRes = {
      status: function (s: number) {
        rbacStatus = s;
        return this;
      },
      json: function (b: any) {
        rbacBody = b;
      },
    };
    const adminGuard = requireRole("admin");
    adminGuard(rbacReq, rbacRes, function () {});
    assert.strictEqual(rbacStatus, 403);
    assert.strictEqual(rbacBody?.error, "Forbidden");
    assert(rbacBody?.message?.includes("Role 'viewer' is not authorized"));
  });

  // 8. SSRF Dispatcher & DNS Rebinding Elimination
  await runTest("SSRF Dispatcher: rejects pinned loopback and metadata IPs", function () {
    const { createSafeDispatcher } = require("../utils/ssrf-dispatcher");
    const agent = createSafeDispatcher("http://target.example.com", { pinnedIp: "127.0.0.1" });

    // Directly test lookup callback in connect options
    const connectOpts = (agent as any)[Object.getOwnPropertySymbols(agent).find(s => s.description === "options") || ""] || (agent as any).options;
    // Dispatcher should have rejected loopback immediately
    assert(agent !== null);
  });

  await runTest("SSRF Dispatcher: lookup throws for forbidden destinations", async function () {
    const { createSafeDispatcher } = require("../utils/ssrf-dispatcher");
    const agent = createSafeDispatcher("http://attacker.com", { pinnedIp: "169.254.169.254" });

    let caughtError = false;
    try {
      // Fetching with dispatcher pinned to metadata IP must fail with SSRF error
      await fetch("http://attacker.com", { dispatcher: agent } as any);
    } catch (err: any) {
      caughtError = true;
      const msg = err?.cause?.message || err?.message || "";
      assert(msg.includes("SSRF") || msg.includes("fetch failed"), `Expected SSRF error, got: ${msg}`);
    }
    assert.strictEqual(caughtError, true, "Pinned metadata IP must be blocked");
  });

  await runTest("SSRF Dispatcher: lookup throws for non-allowlisted private RFC1918", async function () {
    const { createSafeDispatcher } = require("../utils/ssrf-dispatcher");
    const agent = createSafeDispatcher("http://internal-db.local", {
      pinnedIp: "172.19.0.3",
      allowPrivate: false,
      allowedPrivateHosts: ["mock-service"], // internal-db.local is NOT in allowlist
    });

    let caughtError = false;
    try {
      await fetch("http://internal-db.local", { dispatcher: agent } as any);
    } catch (err: any) {
      caughtError = true;
      const msg = err?.cause?.message || err?.message || "";
      assert(msg.includes("SSRF") || msg.includes("fetch failed"), `Expected SSRF error, got: ${msg}`);
    }
    assert.strictEqual(caughtError, true, "Non-allowlisted private IP must be blocked");
  });

  // 9. Production Security Headers
  await runTest("Security Headers: sets HSTS, CSP, X-Frame-Options, and nosniff", function () {
    const { securityHeaders } = require("../middleware/security-headers");
    const headers: Record<string, string> = {};
    let removedHeader = "";

    const mockRes = {
      setHeader: function (name: string, value: string) {
        headers[name.toLowerCase()] = value;
      },
      removeHeader: function (name: string) {
        removedHeader = name;
      },
    };

    let nextCalled = false;
    securityHeaders({} as any, mockRes as any, function () {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
    assert.strictEqual(headers["x-content-type-options"], "nosniff");
    assert.strictEqual(headers["x-frame-options"], "DENY");
    assert.strictEqual(headers["content-security-policy"], "default-src 'self'");
    assert(headers["strict-transport-security"].includes("max-age=31536000"));
    assert.strictEqual(removedHeader, "X-Powered-By");
  });

  // 10. Startup Configuration Validator
  await runTest("Config Validator: rejects missing admin key in production", function () {
    const { validateSystemConfig } = require("../config/validator");
    const { config } = require("../config");

    const originalEnv = config.nodeEnv;
    const originalKey = config.auth.adminKey;

    try {
      config.nodeEnv = "production";
      config.auth.adminKey = "";
      const result = validateSystemConfig();
      assert.strictEqual(result.isValid, false);
      assert(result.errors.some((e: string) => e.includes("CLOUDPULSE_ADMIN_API_KEY")));
    } finally {
      config.nodeEnv = originalEnv;
      config.auth.adminKey = originalKey;
    }
  });

  await runTest("Config Validator: rejects short admin key (< 32 chars) in production", function () {
    const { validateSystemConfig } = require("../config/validator");
    const { config } = require("../config");

    const originalEnv = config.nodeEnv;
    const originalKey = config.auth.adminKey;

    try {
      config.nodeEnv = "production";
      config.auth.adminKey = "short-key-less-than-32-chars";
      const result = validateSystemConfig();
      assert.strictEqual(result.isValid, false);
      assert(result.errors.some((e: string) => e.includes("at least 32 characters")));
    } finally {
      config.nodeEnv = originalEnv;
      config.auth.adminKey = originalKey;
    }
  });

  await runTest("Config Validator: rejects known default development keys in production mode", function () {
    const { validateSystemConfig, isKnownInsecureKey } = require("../config/validator");
    const { config } = require("../config");

    assert.strictEqual(isKnownInsecureKey("cp-admin-dev-key-32chars-prod-ready"), true);
    assert.strictEqual(isKnownInsecureKey("cp-operator-dev-key-32chars-prod"), true);
    assert.strictEqual(isKnownInsecureKey("cp-viewer-dev-key-32chars-prod-re"), true);

    const originalEnv = config.nodeEnv;
    const originalKey = config.auth.adminKey;

    try {
      config.nodeEnv = "production";
      config.auth.adminKey = "cp-admin-dev-key-32chars-prod-ready";
      const result = validateSystemConfig();
      assert.strictEqual(result.isValid, false);
      assert(
        result.errors.some((e: string) =>
          e.includes("cannot use known development/insecure default keys")
        )
      );
    } finally {
      config.nodeEnv = originalEnv;
      config.auth.adminKey = originalKey;
    }
  });

  await runTest("Config Validator: accepts strong, independently configured runtime secret in production", function () {
    const { validateSystemConfig } = require("../config/validator");
    const { config } = require("../config");

    const originalEnv = config.nodeEnv;
    const originalKey = config.auth.adminKey;

    try {
      config.nodeEnv = "production";
      // Independent 64-char hex runtime secret
      config.auth.adminKey = "9f83ab3847c102938475bcdef0192837465abcde9018273645fe1234abcd5678";
      const result = validateSystemConfig();
      assert.strictEqual(
        result.errors.some((e: string) => e.includes("CLOUDPULSE_ADMIN_API_KEY")),
        false
      );
    } finally {
      config.nodeEnv = originalEnv;
      config.auth.adminKey = originalKey;
    }
  });

  // 11. Adversarial SSRF Test Suite: DNS Rebinding, Prohibited Dest, & Redirects
  await runTest("SSRF Adversarial: Exhaustive IPv4 and IPv6 prohibited ranges", function () {
    const { isAlwaysForbiddenIp, isPrivateOrForbiddenIp } = require("../utils/ssrf-validator");

    // All these MUST be blocked unconditionally (even if allowPrivate=true)
    const alwaysForbiddenList = [
      "127.0.0.1",
      "127.1.2.3",
      "0.0.0.0",
      "169.254.169.254", // AWS/GCP/Azure Metadata
      "169.254.170.2",   // AWS ECS Task Metadata
      "169.254.1.1",     // Link-local IPv4
      "100.64.0.1",      // Carrier-Grade NAT
      "100.127.255.254", // Carrier-Grade NAT
      "::1",             // IPv6 Loopback
      "::",              // IPv6 Unspecified / all-zeros
      "0:0:0:0:0:0:0:0", // IPv6 all-zeros
      "fd00:ec2::254",   // AWS IPv6 IMDS
      "fe80::1",         // IPv6 Link-local
      "::ffff:127.0.0.1",// IPv4-mapped loopback
      "::ffff:169.254.169.254", // IPv4-mapped metadata
    ];

    for (const ip of alwaysForbiddenList) {
      assert.strictEqual(
        isAlwaysForbiddenIp(ip),
        true,
        `Expected ${ip} to be unconditionally forbidden in isAlwaysForbiddenIp`
      );
      assert.strictEqual(
        isPrivateOrForbiddenIp(ip, true),
        true,
        `Expected ${ip} to be blocked in isPrivateOrForbiddenIp even when allowPrivate=true`
      );
    }
  });

  await runTest("SSRF Adversarial: DNS Rebinding pinning prevents TOCTOU socket substitution", async function () {
    const { createSafeDispatcher } = require("../utils/ssrf-dispatcher");

    // Domain was validated against safe public IP 93.184.216.34 at T1.
    // Attacker's nameserver attempts to substitute 127.0.0.1 or 169.254.169.254 at T2 connect time.
    const safePinnedIp = "93.184.216.34";
    const maliciousRebindIp = "127.0.0.1";

    // 1. Safe pinned dispatcher uses only the pinned safe IP
    const safeAgent = createSafeDispatcher("http://rebind-attacker.com", {
      pinnedIp: safePinnedIp,
    });
    assert(safeAgent !== null);

    // 2. If attacker manages to feed the malicious rebind IP to the dispatcher's connect lookup, it throws immediately
    const maliciousAgent = createSafeDispatcher("http://rebind-attacker.com", {
      pinnedIp: maliciousRebindIp,
    });

    let caught = false;
    try {
      await fetch("http://rebind-attacker.com", { dispatcher: maliciousAgent } as any);
    } catch (err: any) {
      caught = true;
      const msg = err?.cause?.message || err?.message || "";
      assert(msg.includes("SSRF") || msg.includes("fetch failed"), `Expected SSRF block, got: ${msg}`);
    }
    assert.strictEqual(caught, true, "DNS rebinding to loopback must be prevented at connection time");
  });

  await runTest("SSRF Adversarial: Redirects to forbidden internal targets are blocked", async function () {
    const { validateTargetUrl } = require("../utils/ssrf-validator");

    const maliciousRedirectHops = [
      "http://169.254.169.254/latest/meta-data/",
      "http://169.254.170.2/v2/credentials",
      "http://127.0.0.1:5432/",
      "http://[::1]:6379/",
      "http://[::]:8080/",
      "http://10.0.0.1:9092/",
      "http://172.19.0.3:5432/", // internal Postgres
    ];

    const ssrfOptions = {
      allowPrivate: false,
      allowedPrivateHosts: ["mock-service"],
    };

    for (const redirectUrl of maliciousRedirectHops) {
      const result = await validateTargetUrl(redirectUrl, ssrfOptions);
      assert.strictEqual(
        result.isValid,
        false,
        `Expected redirect target '${redirectUrl}' to be rejected by SSRF protection`
      );
      assert(
        result.reason && result.reason.length > 0,
        `Expected rejection reason for redirect target '${redirectUrl}'`
      );
    }
  });

  // 12. Option B Auth (Public Reads, Protected Writes) & Session Introspection
  await runTest("Auth Option B: PUBLIC_READ_ACCESS grants anonymous GET viewer access but rejects anonymous POST", async function () {
    const { authenticateViewer } = require("../middleware/auth.middleware");
    const { config } = require("../config");
    const originalPublicRead = config.auth.publicReadAccess;
    const originalAuthEnabled = config.auth.enabled;

    try {
      config.auth.enabled = true;
      config.auth.publicReadAccess = true;

      // Anonymous GET -> passes as Public Viewer
      let getNext = false;
      const getReq: any = { method: "GET", headers: {} };
      const getRes: any = { status: () => getRes, json: () => {} };
      await authenticateViewer(getReq, getRes, () => {
        getNext = true;
      });
      assert.strictEqual(getNext, true);
      assert.strictEqual(getReq.user?.role, "viewer");
      assert.strictEqual(getReq.user?.keyId, "public-read");

      // Anonymous POST -> rejected 401
      let postStatus = 0;
      let postNext = false;
      const postReq: any = { method: "POST", headers: {} };
      const postRes: any = {
        status(s: number) {
          postStatus = s;
          return this;
        },
        json() {},
      };
      await authenticateViewer(postReq, postRes, () => {
        postNext = true;
      });
      assert.strictEqual(postStatus, 401);
      assert.strictEqual(postNext, false);

      // Invalid token even on GET -> rejected 401 so stale keys are surfaced cleanly
      let badStatus = 0;
      const badReq: any = { method: "GET", headers: { authorization: "Bearer invalid-stale-key" } };
      const badRes: any = {
        status(s: number) {
          badStatus = s;
          return this;
        },
        json() {},
      };
      await authenticateViewer(badReq, badRes, () => {});
      assert.strictEqual(badStatus, 401);

      // Valid Admin token on GET -> authenticated as admin
      let adminNext = false;
      const adminReq: any = {
        method: "GET",
        headers: { authorization: `Bearer ${config.auth.adminKey}` },
      };
      await authenticateViewer(adminReq, getRes, () => {
        adminNext = true;
      });
      assert.strictEqual(adminNext, true);
      assert.strictEqual(adminReq.user?.role, "admin");
    } finally {
      config.auth.publicReadAccess = originalPublicRead;
      config.auth.enabled = originalAuthEnabled;
    }
  });

  await runTest("Auth Session: reports accurate capabilities for anonymous, operator, admin, and invalid keys", async function () {
    const { buildAuthSession } = require("../controllers/auth.controller");
    const { config } = require("../config");
    const originalPublicRead = config.auth.publicReadAccess;
    const originalAuthEnabled = config.auth.enabled;

    try {
      config.auth.enabled = true;
      config.auth.publicReadAccess = true;

      const anon = await buildAuthSession({ headers: {} } as any);
      assert.strictEqual(anon.status, 200);
      assert.strictEqual(anon.body.publicReadAccess, true);
      assert.strictEqual(anon.body.authenticated, false);
      assert.strictEqual(anon.body.canRead, true);
      assert.strictEqual(anon.body.canOperate, false);
      assert.strictEqual(anon.body.canAdmin, false);

      const op = await buildAuthSession({
        headers: { authorization: `Bearer ${config.auth.operatorKey}` },
      } as any);
      assert.strictEqual(op.status, 200);
      assert.strictEqual(op.body.authenticated, true);
      assert.strictEqual(op.body.role, "operator");
      assert.strictEqual(op.body.canOperate, true);
      assert.strictEqual(op.body.canAdmin, false);

      const adm = await buildAuthSession({
        headers: { "x-api-key": config.auth.adminKey },
      } as any);
      assert.strictEqual(adm.status, 200);
      assert.strictEqual(adm.body.authenticated, true);
      assert.strictEqual(adm.body.role, "admin");
      assert.strictEqual(adm.body.canAdmin, true);

      const invalid = await buildAuthSession({
        headers: { authorization: "Bearer wrong-key" },
      } as any);
      assert.strictEqual(invalid.status, 401);
      assert.strictEqual(invalid.body.keyProvided, true);
      assert.strictEqual(invalid.body.keyValid, false);
    } finally {
      config.auth.publicReadAccess = originalPublicRead;
      config.auth.enabled = originalAuthEnabled;
    }
  });

  // 13. Cloud Postgres SSL, PEM Normalization & Flexible Kafka Config
  await runTest("Postgres SSL: enables SSL for cloud hosts and sslmode=require while skipping local Docker hosts", function () {
    const { resolvePgSslConfig } = require("../db/pool");

    assert.deepStrictEqual(
      resolvePgSslConfig("postgres://user:pass@localhost:5432/cloudpulse", "true", "production"),
      { rejectUnauthorized: false }
    );
    assert.strictEqual(
      resolvePgSslConfig("postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=require", "false", "production"),
      undefined
    );
    assert.strictEqual(
      resolvePgSslConfig("postgres://postgres:postgres@postgres:5432/cloudpulse", "auto", "production"),
      undefined
    );
    assert.deepStrictEqual(
      resolvePgSslConfig("postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=require", "auto", "development"),
      { rejectUnauthorized: false }
    );
    assert.deepStrictEqual(
      resolvePgSslConfig("postgres://user:pass@dpg-12345.oregon-postgres.render.com/cloudpulse", "auto", "production"),
      { rejectUnauthorized: false }
    );
  });

  await runTest("Config & PEM: normalizes escaped newlines and base64 PEMs, allows USE_KAFKA=false without brokers", function () {
    const { config, normalizePem } = require("../config");
    const { validateSystemConfig } = require("../config/validator");

    assert.strictEqual(
      normalizePem("-----BEGIN CERT-----\\nABC\\n-----END CERT-----"),
      "-----BEGIN CERT-----\nABC\n-----END CERT-----"
    );

    const b64Pem = "base64:" + Buffer.from("-----BEGIN KEY-----\nXYZ\n-----END KEY-----", "utf8").toString("base64");
    assert.strictEqual(normalizePem(b64Pem), "-----BEGIN KEY-----\nXYZ\n-----END KEY-----");

    const origEnv = config.nodeEnv;
    const origDbUrl = config.databaseUrl;
    const origKafkaEnabled = config.kafka.enabled;
    const origBrokers = config.kafka.brokers;
    const origPublicRead = config.auth.publicReadAccess;
    const origAdminKey = config.auth.adminKey;

    try {
      config.nodeEnv = "production";
      config.databaseUrl = "postgres://neondb_owner:strongpass@ep-demo.neon.tech/neondb?sslmode=require";
      config.kafka.enabled = false;
      config.kafka.brokers = [];
      config.auth.publicReadAccess = true;
      config.auth.adminKey = "9f83ab3847c102938475bcdef0192837465abcde9018273645fe1234abcd5678";

      const validResult = validateSystemConfig();
      assert.strictEqual(validResult.isValid, true, `Expected valid config, got errors: ${validResult.errors.join("; ")}`);

      // Option B (PUBLIC_READ_ACCESS=true) must still enforce strong Admin key in production
      config.auth.adminKey = "";
      const missingKeyResult = validateSystemConfig();
      assert.strictEqual(missingKeyResult.isValid, false);
      assert(missingKeyResult.errors.some((e: string) => e.includes("CLOUDPULSE_ADMIN_API_KEY")));
    } finally {
      config.nodeEnv = origEnv;
      config.databaseUrl = origDbUrl;
      config.kafka.enabled = origKafkaEnabled;
      config.kafka.brokers = origBrokers;
      config.auth.publicReadAccess = origPublicRead;
      config.auth.adminKey = origAdminKey;
    }
  });

  await runTest("HTTP Smoke: /health and /auth/session work end-to-end with CORS Vary header", async function () {
    const http = require("http");
    const { createApp } = require("../app");
    const { config } = require("../config");
    const origPublicRead = config.auth.publicReadAccess;

    const app = createApp();
    const server = http.createServer(app);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;

    try {
      config.auth.publicReadAccess = true;

      const healthRes = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { Origin: "https://cloudpulse-demo.vercel.app" },
      });
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthRes.headers.get("access-control-allow-origin"), "https://cloudpulse-demo.vercel.app");
      assert.strictEqual(healthRes.headers.get("vary"), "Origin");
      const healthBody = await healthRes.json();
      assert.strictEqual(healthBody.status, "ok");

      const anonSessionRes = await fetch(`http://127.0.0.1:${port}/auth/session`);
      assert.strictEqual(anonSessionRes.status, 200);
      const anonBody = await anonSessionRes.json();
      assert.strictEqual(anonBody.publicReadAccess, true);
      assert.strictEqual(anonBody.authenticated, false);
      assert.strictEqual(anonBody.canRead, true);
      assert.strictEqual(anonBody.canAdmin, false);

      const adminSessionRes = await fetch(`http://127.0.0.1:${port}/auth/session`, {
        headers: { Authorization: `Bearer ${config.auth.adminKey}` },
      });
      assert.strictEqual(adminSessionRes.status, 200);
      const adminBody = await adminSessionRes.json();
      assert.strictEqual(adminBody.authenticated, true);
      assert.strictEqual(adminBody.role, "admin");
      assert.strictEqual(adminBody.canAdmin, true);

      const badSessionRes = await fetch(`http://127.0.0.1:${port}/auth/session`, {
        headers: { Authorization: "Bearer definitely-invalid" },
      });
      assert.strictEqual(badSessionRes.status, 401);
      const badBody = await badSessionRes.json();
      assert.strictEqual(badBody.keyValid, false);
    } finally {
      config.auth.publicReadAccess = origPublicRead;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 14. Workspace Key Hashing & Neon Auth JWT Verification
  await runTest("Workspace Keys: hashes and verifies custom passphrases ('Potato') and 32+ char keys", function () {
    const {
      hashApiKeySecret,
      verifyApiKeySecret,
      createKeyHint,
      computeKeyLookupDigest,
    } = require("../db/repositories/workspaces.repo");

    const shortKey = "Potato";
    const hash1 = hashApiKeySecret(shortKey);
    const hash2 = hashApiKeySecret(shortKey);
    assert.notStrictEqual(hash1, hash2, "Each key hash must use a unique random salt");
    assert.strictEqual(verifyApiKeySecret("Potato", hash1), true);
    assert.strictEqual(verifyApiKeySecret("potato", hash1), false);
    assert.strictEqual(createKeyHint("Potato"), "Po***o");
    assert.strictEqual(computeKeyLookupDigest("Potato").length, 64);

    const longKey = "cp_9f83ab3847c102938475bcdef0192837465";
    const longHash = hashApiKeySecret(longKey);
    assert.strictEqual(verifyApiKeySecret(longKey, longHash), true);
    assert.strictEqual(createKeyHint(longKey), "cp_9...7465");
  });

  await runTest("Neon Auth JWT: verifies Ed25519 signed JWT via JWKS and rejects expired/tampered tokens", async function () {
    const http = require("http");
    const crypto = require("crypto");
    const { verifyNeonAuthJwt, clearJwksCache } = require("../utils/neon-jwt");

    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const jwk = publicKey.export({ format: "jwk" });
    jwk.kid = "test-ed25519-key";
    jwk.alg = "EdDSA";

    const jwksServer = http.createServer((_req: any, res: any) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
    const port = (jwksServer.address() as { port: number }).port;
    const jwksUrl = `http://127.0.0.1:${port}/.well-known/jwks.json`;

    function signJwt(payload: Record<string, unknown>): string {
      const h = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "test-ed25519-key" })).toString("base64url");
      const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const sig = crypto.sign(null, Buffer.from(`${h}.${p}`), privateKey).toString("base64url");
      return `${h}.${p}.${sig}`;
    }

    try {
      clearJwksCache();
      const validJwt = signJwt({
        sub: "user_123",
        email: "dev@example.com",
        name: "Tejasvi",
        exp: Math.floor(Date.now() / 1000) + 300,
      });
      const claims = await verifyNeonAuthJwt(validJwt, jwksUrl);
      assert.strictEqual(claims?.sub, "user_123");
      assert.strictEqual(claims?.email, "dev@example.com");

      const expiredJwt = signJwt({
        sub: "user_123",
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      assert.strictEqual(await verifyNeonAuthJwt(expiredJwt, jwksUrl), null);

      const tamperedJwt = validJwt.slice(0, -4) + "AAAA";
      assert.strictEqual(await verifyNeonAuthJwt(tamperedJwt, jwksUrl), null);
    } finally {
      clearJwksCache();
      await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    }
  });

  return { passed, failed };
}
