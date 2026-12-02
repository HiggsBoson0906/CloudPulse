import dotenv from "dotenv";

// Load .env if present
dotenv.config();

export type KafkaSaslMechanism = "plain" | "scram-sha-256" | "scram-sha-512";

export interface AppConfig {
  port: number;
  nodeEnv: string;
  serviceName: string;
  databaseUrl: string;
  db: {
    sslMode: "auto" | "true" | "false";
  };
  redisUrl: string;
  kafka: {
    enabled: boolean;
    brokers: string[];
    clientId: string;
    groupId: string;
    healthTopic: string;
    dlqTopic: string;
    numPartitions: number;
    ssl: {
      enabled: boolean;
      rejectUnauthorized: boolean;
      ca?: string;
      cert?: string;
      key?: string;
    };
    sasl: {
      enabled: boolean;
      mechanism: KafkaSaslMechanism;
      username: string;
      password: string;
    };
  };
  monitoring: {
    loopIntervalMs: number;
    concurrency: number;
    defaultTimeoutMs: number;
    allowPrivateTargets: boolean;
    allowedPrivateHosts: string[];
  };
  worker: {
    embedded: boolean;
    autoMigrate: boolean;
  };
  auth: {
    enabled: boolean;
    publicReadAccess: boolean;
    adminKey: string;
    operatorKey: string;
    viewerKey: string;
    neonAuthBaseUrl: string;
    neonAuthJwksUrl: string;
  };
  limits: {
    maxServicesPerWorkspace: number;
    minCheckIntervalSeconds: number;
  };
  cors: {
    allowedOrigins: string[];
  };
}

function parseList(val?: string): string[] {
  if (!val) return [];
  return val
    .split(",")
    .map(function (b) {
      return b.trim().toLowerCase();
    })
    .filter(Boolean);
}

function parseBrokers(val?: string): string[] {
  if (val === undefined) return ["localhost:9092"];
  const trimmed = val.trim();
  if (!trimmed) return [];
  return trimmed
    .split(",")
    .map(function (b) {
      return b.trim();
    })
    .filter(Boolean);
}

/**
 * Normalizes PEM certificates/keys supplied in environment variables.
 * Supports multi-line strings, literal "\n" escaped strings, and "base64:<encoded>" values.
 */
export function normalizePem(val?: string): string | undefined {
  if (!val) return undefined;
  let trimmed = val.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith("base64:")) {
    const b64 = trimmed.slice("base64:".length).trim();
    trimmed = Buffer.from(b64, "base64").toString("utf8").trim();
  }

  return trimmed.replace(/\\n/g, "\n");
}

function parsePgSslMode(val?: string): "auto" | "true" | "false" {
  const normalized = (val || "auto").trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "require") {
    return "true";
  }
  if (normalized === "false" || normalized === "0" || normalized === "disable") {
    return "false";
  }
  return "auto";
}

function parseSaslMechanism(val?: string): KafkaSaslMechanism {
  const normalized = (val || "scram-sha-256").trim().toLowerCase();
  if (normalized === "plain" || normalized === "scram-sha-256" || normalized === "scram-sha-512") {
    return normalized;
  }
  return "scram-sha-256";
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const parsed = parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const isProduction = (process.env.NODE_ENV || "development") === "production";
const kafkaSaslUsername = (process.env.KAFKA_SASL_USERNAME || "").trim();
const kafkaSaslPassword = (process.env.KAFKA_SASL_PASSWORD || "").trim();
const kafkaSaslEnabled = Boolean(kafkaSaslUsername || kafkaSaslPassword);
const kafkaCa = normalizePem(process.env.KAFKA_SSL_CA);
const kafkaCert = normalizePem(process.env.KAFKA_SSL_CERT);
const kafkaKey = normalizePem(process.env.KAFKA_SSL_KEY);
const kafkaSslEnabled =
  process.env.KAFKA_SSL === "true" ||
  Boolean(kafkaCa || kafkaCert || kafkaKey || kafkaSaslEnabled);

const neonAuthBaseUrl = (process.env.NEON_AUTH_BASE_URL || "").trim().replace(/\/+$/, "");
const neonAuthJwksUrl =
  (process.env.NEON_AUTH_JWKS_URL || "").trim() ||
  (neonAuthBaseUrl ? `${neonAuthBaseUrl}/.well-known/jwks.json` : "");

export const config: AppConfig = {
  port: process.env.PORT ? parseInt(process.env.PORT, 10) : 3000,
  nodeEnv: process.env.NODE_ENV || "development",
  serviceName: process.env.SERVICE_NAME || "cloudpulse",
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgres://postgres:postgres@localhost:5432/cloudpulse",
  db: {
    sslMode: parsePgSslMode(process.env.PGSSL),
  },
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  kafka: {
    enabled: process.env.USE_KAFKA !== "false",
    brokers: parseBrokers(process.env.KAFKA_BROKERS),
    clientId: process.env.KAFKA_CLIENT_ID || "cloudpulse",
    groupId: process.env.KAFKA_GROUP_ID || "cloudpulse-event-processor",
    healthTopic: process.env.KAFKA_HEALTH_TOPIC || "cloudpulse.health-checks.v1",
    dlqTopic: process.env.KAFKA_DLQ_TOPIC || "cloudpulse.health-checks.dlq",
    numPartitions: parsePositiveInt(process.env.KAFKA_NUM_PARTITIONS, 3),
    ssl: {
      enabled: kafkaSslEnabled,
      rejectUnauthorized: process.env.KAFKA_SSL_REJECT_UNAUTHORIZED !== "false",
      ca: kafkaCa,
      cert: kafkaCert,
      key: kafkaKey,
    },
    sasl: {
      enabled: kafkaSaslEnabled,
      mechanism: parseSaslMechanism(process.env.KAFKA_SASL_MECHANISM),
      username: kafkaSaslUsername,
      password: kafkaSaslPassword,
    },
  },
  monitoring: {
    loopIntervalMs: parsePositiveInt(process.env.WORKER_CHECK_INTERVAL_MS, 5000),
    concurrency: parsePositiveInt(process.env.WORKER_CONCURRENCY, 10),
    defaultTimeoutMs: parsePositiveInt(process.env.DEFAULT_TIMEOUT_MS, 5000),
    // Production strictly disallows blanket private-target access; only explicit allowedPrivateHosts are permitted
    allowPrivateTargets: isProduction
      ? false
      : process.env.ALLOW_PRIVATE_TARGETS === "true",
    allowedPrivateHosts: parseList(process.env.ALLOWED_PRIVATE_HOSTS),
  },
  worker: {
    embedded: process.env.ENABLE_EMBEDDED_WORKER === "true",
    autoMigrate: process.env.AUTO_MIGRATE === "true",
  },
  auth: {
    enabled: process.env.AUTH_ENABLED !== "false",
    publicReadAccess: process.env.PUBLIC_READ_ACCESS === "true",
    adminKey:
      process.env.CLOUDPULSE_ADMIN_API_KEY ||
      process.env.ADMIN_API_KEY ||
      (isProduction ? "" : "cp-admin-dev-key-32chars-prod-ready"),
    operatorKey:
      process.env.CLOUDPULSE_OPERATOR_API_KEY ||
      process.env.OPERATOR_API_KEY ||
      (isProduction ? "" : "cp-operator-dev-key-32chars-prod"),
    viewerKey:
      process.env.CLOUDPULSE_VIEWER_API_KEY ||
      process.env.VIEWER_API_KEY ||
      (isProduction ? "" : "cp-viewer-dev-key-32chars-prod-re"),
    neonAuthBaseUrl,
    neonAuthJwksUrl,
  },
  limits: {
    maxServicesPerWorkspace: parsePositiveInt(process.env.MAX_SERVICES_PER_WORKSPACE, 10),
    minCheckIntervalSeconds: parsePositiveInt(process.env.MIN_CHECK_INTERVAL_SECONDS, 15),
  },
  cors: {
    allowedOrigins: parseList(process.env.CORS_ALLOWED_ORIGINS || "*"),
  },
};
