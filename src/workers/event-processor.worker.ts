import { config } from "../config";
import { startEventConsumer, stopEventConsumer } from "../kafka/consumer";
import { ensureKafkaTopics } from "../kafka/client";
import { closeProducer } from "../kafka/producer";
import { closeRedis } from "../redis/client";
import { closePool } from "../db/pool";
import { processHealthCheckEvent } from "../services/event-processor.service";
import { enforceStartupConfig } from "../config/validator";
import { logger } from "../utils/logger";

export async function startEventProcessorLoop(): Promise<void> {
  if (!config.kafka.enabled) {
    logger.info(
      "EventProcessor",
      "USE_KAFKA=false: Event processing runs directly inside the monitoring worker. Skipping Kafka consumer startup."
    );
    return;
  }

  logger.info("EventProcessor", "Starting Kafka event processor worker...");
  await ensureKafkaTopics();
  await startEventConsumer(processHealthCheckEvent);
  logger.info("EventProcessor", "Kafka consumer subscribed and actively processing events.");
}

export async function stopEventProcessorLoop(): Promise<void> {
  await stopEventConsumer();
}

async function handleShutdown(signal: string): Promise<void> {
  logger.info("EventProcessor", `Received ${signal}. Shutting down event processor...`);

  try {
    await stopEventProcessorLoop();
    await closeProducer();
    await closeRedis();
    await closePool();
    logger.info("EventProcessor", "Shutdown complete.");
    process.exit(0);
  } catch (err: unknown) {
    logger.error("EventProcessor", "Error during event processor shutdown:", err);
    process.exit(1);
  }
}

if (require.main === module) {
  enforceStartupConfig();
  process.on("SIGTERM", function (): void {
    void handleShutdown("SIGTERM");
  });
  process.on("SIGINT", function (): void {
    void handleShutdown("SIGINT");
  });

  startEventProcessorLoop().catch(function (err: unknown): void {
    logger.error("EventProcessor", "Fatal startup error in event processor worker:", err);
    process.exit(1);
  });
}
