import { Kafka, KafkaConfig, logLevel, SASLOptions } from "kafkajs";
import { config } from "../config";
import { logger } from "../utils/logger";
import { KAFKA_TOPICS } from "./topics";

let kafkaInstance: Kafka | null = null;

function buildSaslConfig(): SASLOptions | undefined {
  if (!config.kafka.sasl.enabled) {
    return undefined;
  }

  const { mechanism, username, password } = config.kafka.sasl;
  if (!username || !password) {
    return undefined;
  }

  return {
    mechanism,
    username,
    password,
  };
}

function buildSslConfig(): KafkaConfig["ssl"] {
  if (!config.kafka.ssl.enabled) {
    return undefined;
  }

  const sslConfig: NonNullable<Exclude<KafkaConfig["ssl"], boolean>> = {
    rejectUnauthorized: config.kafka.ssl.rejectUnauthorized,
  };

  if (config.kafka.ssl.ca) {
    sslConfig.ca = [config.kafka.ssl.ca];
  }
  if (config.kafka.ssl.cert) {
    sslConfig.cert = config.kafka.ssl.cert;
  }
  if (config.kafka.ssl.key) {
    sslConfig.key = config.kafka.ssl.key;
  }

  return sslConfig;
}

export function getKafka(): Kafka {
  if (!kafkaInstance) {
    const kafkaConfig: KafkaConfig = {
      clientId: config.kafka.clientId,
      brokers: config.kafka.brokers,
      logLevel: logLevel.WARN,
      connectionTimeout: 10000,
      requestTimeout: 30000,
      retry: {
        initialRetryTime: 300,
        retries: 8,
      },
    };

    const ssl = buildSslConfig();
    if (ssl !== undefined) {
      kafkaConfig.ssl = ssl;
    }

    const sasl = buildSaslConfig();
    if (sasl !== undefined) {
      kafkaConfig.sasl = sasl;
    }

    kafkaInstance = new Kafka(kafkaConfig);
  }
  return kafkaInstance;
}

export async function ensureKafkaTopics(): Promise<void> {
  if (!config.kafka.enabled) {
    return;
  }

  const kafka = getKafka();
  const admin = kafka.admin();

  try {
    await admin.connect();
    const existingTopics = await admin.listTopics();

    const topicsToCreate = [
      {
        topic: KAFKA_TOPICS.HEALTH_CHECKS,
        numPartitions: config.kafka.numPartitions,
        replicationFactor: 1,
      },
      {
        topic: KAFKA_TOPICS.DEAD_LETTER,
        numPartitions: 1,
        replicationFactor: 1,
      },
    ].filter(function (t) {
      return !existingTopics.includes(t.topic);
    });

    if (topicsToCreate.length > 0) {
      logger.info(
        "Kafka",
        `Creating topics (${config.kafka.numPartitions} partitions): ${topicsToCreate
          .map(function (t) {
            return t.topic;
          })
          .join(", ")}`
      );
      await admin.createTopics({
        topics: topicsToCreate,
        waitForLeaders: true,
      });
    }
  } catch (err: unknown) {
    logger.warn("Kafka", "Topic verification warning (broker may auto-create or still be starting):", err);
  } finally {
    try {
      await admin.disconnect();
    } catch {
      // Ignore disconnect error
    }
  }
}
