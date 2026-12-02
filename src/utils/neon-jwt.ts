import crypto from "crypto";
import { config } from "../config";
import { logger } from "./logger";

export interface NeonJwtClaims {
  sub: string;
  email?: string;
  name?: string;
  exp?: number;
  nbf?: number;
  iss?: string;
}

interface JwkKey extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwksCacheEntry {
  keys: JwkKey[];
  fetchedAt: number;
}

const JWKS_TTL_MS = 10 * 60 * 1000;
const jwksCache = new Map<string, JwksCacheEntry>();

export function looksLikeJwt(token: string): boolean {
  const parts = token.split(".");
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const jsonStr = Buffer.from(segment, "base64url").toString("utf8");
    return JSON.parse(jsonStr) as T;
  } catch {
    return null;
  }
}

async function fetchJwks(jwksUrl: string, forceRefresh = false): Promise<JwkKey[]> {
  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys;
  }

  const res = await fetch(jwksUrl, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Neon Auth JWKS (${res.status})`);
  }
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  jwksCache.set(jwksUrl, { keys, fetchedAt: Date.now() });
  return keys;
}

function verifySignatureWithJwk(
  alg: string,
  signingInput: string,
  signature: Buffer,
  jwk: JwkKey
): boolean {
  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const data = Buffer.from(signingInput, "utf8");

  if (alg === "EdDSA") {
    return crypto.verify(null, data, publicKey, signature);
  }
  if (alg === "RS256") {
    return crypto.verify("RSA-SHA256", data, publicKey, signature);
  }
  if (alg === "ES256") {
    return crypto.verify("sha256", data, { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
  }
  return false;
}

export async function verifyNeonAuthJwt(
  token: string,
  jwksUrlOverride?: string
): Promise<NeonJwtClaims | null> {
  const jwksUrl = jwksUrlOverride || config.auth.neonAuthJwksUrl;
  if (!jwksUrl || !looksLikeJwt(token)) {
    return null;
  }

  const parts = token.split(".");
  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
  const payload = decodeBase64UrlJson<NeonJwtClaims>(payloadSeg);

  if (!header?.alg || !payload?.sub) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === "number" && payload.exp <= nowSec) {
    return null;
  }
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) {
    return null;
  }

  const signature = Buffer.from(sigSeg, "base64url");
  const signingInput = `${headerSeg}.${payloadSeg}`;

  try {
    let keys = await fetchJwks(jwksUrl, false);
    let candidateKeys = header.kid ? keys.filter((k) => k.kid === header.kid) : keys;

    if (header.kid && candidateKeys.length === 0) {
      // Key rotation: force refresh once if kid not in cached JWKS
      keys = await fetchJwks(jwksUrl, true);
      candidateKeys = keys.filter((k) => k.kid === header.kid);
    }

    for (const jwk of candidateKeys) {
      if (verifySignatureWithJwk(header.alg, signingInput, signature, jwk)) {
        return payload;
      }
    }
  } catch (err: unknown) {
    logger.warn(
      "NeonAuth",
      "JWT verification failed:",
      err instanceof Error ? err.message : err
    );
  }

  return null;
}

export function clearJwksCache(): void {
  jwksCache.clear();
}
