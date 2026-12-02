import crypto from "crypto";
import * as checksRepo from "../db/repositories/checks.repo";
import * as metricsRepo from "../db/repositories/metrics.repo";
import { evaluateAlertRulesForCheck } from "./alert-engine.service";
import { cacheService } from "../redis/cache.service";
import { HealthCheckEvent, HealthCheckEventPayload } from "../types/event.types";
import { logger } from "../utils/logger";

export function buildHealthCheckEvent(
  payload: HealthCheckEventPayload,
  producer = "cloudpulse-monitoring-worker"
): HealthCheckEvent {
  return {
    id: crypto.randomUUID(),
    type: "cloudpulse.health-check.v1",
    version: "1.0.0",
    producer,
    timestamp: new Date().toISOString(),
    payload,
  };
}

/**
 * Persists a health check result, recomputes 15-minute rollups, evaluates alert rules,
 * and invalidates cached dashboard telemetry.
 * Shared by both the Kafka consumer worker and the direct in-process fallback mode.
 */
export async function processHealthCheckEvent(event: HealthCheckEvent): Promise<void> {
  const { payload } = event;
  logger.debug(
    "EventProcessor",
    `Processing health check event for service ${payload.serviceId} (status: ${payload.statusCode}, latency: ${payload.latencyMs}ms)`
  );

  // 1. Durable storage in PostgreSQL
  try {
    await checksRepo.recordHealthCheck({
      serviceId: payload.serviceId,
      checkTimestamp: payload.checkTimestamp,
      statusCode: payload.statusCode,
      latencyMs: payload.latencyMs,
      isSuccess: payload.isSuccess,
      failureReason: payload.failureReason,
    });
  } catch (err: unknown) {
    // If service was deleted while event was in-flight, discard gracefully
    if (typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "23503") {
      logger.info("EventProcessor", `Service ${payload.serviceId} was deleted while event was in-flight. Discarding.`);
      return;
    }
    throw err;
  }

  // 2. Compute rollups (15m window) and store aggregate
  try {
    const liveMetrics = await metricsRepo.computeLiveMetrics(payload.serviceId, 15);
    await metricsRepo.upsertMetricAggregate(liveMetrics);
  } catch (metricsErr: unknown) {
    logger.warn("EventProcessor", `Failed updating metric aggregates for service ${payload.serviceId}:`, metricsErr);
  }

  // 3. Evaluate alert rules & group into incidents
  try {
    await evaluateAlertRulesForCheck(payload);
  } catch (alertErr: unknown) {
    logger.error("EventProcessor", `Failed evaluating alert rules for service ${payload.serviceId}:`, alertErr);
  }

  // 4. Invalidate cached dashboard metrics so next request sees latest data
  await cacheService.invalidateServiceCache(payload.serviceId, payload.workspaceId);
}
