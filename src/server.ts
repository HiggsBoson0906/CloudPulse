import app from "./app";
import { config } from "./config";
import { enforceStartupConfig } from "./config/validator";
import { runMigrations } from "./db/migrate";
import { closePool } from "./db/pool";
import { closeRedis } from "./redis/client";
import { closeProducer } from "./kafka/producer";
import { startMonitoringLoop, stopMonitoringLoop } from "./workers/monitoring.worker";
import { startEventProcessorLoop, stopEventProcessorLoop } from "./workers/event-processor.worker";
import { logger } from "./utils/logger";

let isShuttingDown = false;
let consumerRetryTimer: ReturnType<typeof setTimeout> | null = null;

function startEmbeddedConsumerWithRetry(attempt = 1): void {
  if (isShuttingDown || !config.kafka.enabled) return;

  startEventProcessorLoop().catch(function (err: unknown): void {
    if (isShuttingDown) return;
    const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(attempt - 1, 4)));
    logger.warn(
      "Server",
      `Embedded Kafka event consumer failed to connect (attempt ${attempt}). Retrying in ${delayMs}ms...`,
      err instanceof Error ? err.message : err
    );
    consumerRetryTimer = setTimeout(function (): void {
      startEmbeddedConsumerWithRetry(attempt + 1);
    }, delayMs);
    consumerRetryTimer.unref();
  });
}

async function startServer(): Promise<void> {
  // Enforce startup configuration validation before running migrations or listening
  enforceStartupConfig();

  if (config.worker.autoMigrate) {
    logger.info("Server", "AUTO_MIGRATE=true: Applying pending database migrations...");
    await runMigrations();
  }

  const port = config.port;
  const serviceName = config.serviceName;

  const server = app.listen(port, function (): void {
    logger.info(
      "Server",
      `[${serviceName}] HTTP API listening on port ${port} (env: ${config.nodeEnv}, kafka: ${config.kafka.enabled}, embeddedWorker: ${config.worker.embedded}, publicRead: ${config.auth.publicReadAccess})`
    );
  });

  if (config.worker.embedded) {
    logger.info("Server", "ENABLE_EMBEDDED_WORKER=true: Starting embedded monitoring loop...");
    void startMonitoringLoop();
    if (config.kafka.enabled) {
      startEmbeddedConsumerWithRetry();
    }
  }

  async function handleGracefulShutdown(signal: string): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info("Server", `Received ${signal}. Shutting down HTTP server gracefully...`);
    stopMonitoringLoop();

    if (consumerRetryTimer) {
      clearTimeout(consumerRetryTimer);
      consumerRetryTimer = null;
    }

    server.close(async function (): Promise<void> {
      logger.info("Server", "Closed HTTP connections. Closing downstream resources...");
      try {
        if (config.worker.embedded && config.kafka.enabled) {
          await stopEventProcessorLoop();
        }
        await closeProducer();
        await closeRedis();
        await closePool();
        logger.info("Server", "Graceful shutdown complete.");
        process.exit(0);
      } catch (err: unknown) {
        logger.error("Server", "Error during resource shutdown:", err);
        process.exit(1);
      }
    });

    // Hard timeout if shutdown hangs
    setTimeout(function (): void {
      logger.error("Server", "Forced shutdown timeout reached (10s). Exiting.");
      process.exit(1);
    }, 10000).unref();
  }

  process.on("SIGTERM", function (): void {
    void handleGracefulShutdown("SIGTERM");
  });

  process.on("SIGINT", function (): void {
    void handleGracefulShutdown("SIGINT");
  });
}

startServer().catch(async function (err: unknown): Promise<void> {
  logger.error("Server", "Fatal server startup error:", err);
  try {
    await closePool();
  } catch {
    // Ignore cleanup error on failed startup
  }
  process.exit(1);
});
