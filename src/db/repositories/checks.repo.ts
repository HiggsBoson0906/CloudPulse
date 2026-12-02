import { query } from "../pool";
import { CreateHealthCheckInput, HealthCheckResult, HealthCheckRow } from "../../types/check.types";

export function mapRowToCheck(row: HealthCheckRow): HealthCheckResult {
  return {
    id: row.id,
    serviceId: row.service_id,
    checkTimestamp: row.check_timestamp.toISOString(),
    statusCode: row.status_code,
    latencyMs: row.latency_ms,
    isSuccess: row.is_success,
    failureReason: row.failure_reason,
    createdAt: row.created_at.toISOString(),
  };
}

export async function recordHealthCheck(input: CreateHealthCheckInput): Promise<HealthCheckResult | null> {
  const sql = `
    INSERT INTO health_check_results (
      service_id,
      check_timestamp,
      status_code,
      latency_ms,
      is_success,
      failure_reason
    ) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (service_id, check_timestamp) DO NOTHING
    RETURNING
      id,
      service_id,
      check_timestamp,
      status_code,
      latency_ms,
      is_success,
      failure_reason,
      created_at;
  `;

  const params: unknown[] = [
    input.serviceId,
    input.checkTimestamp,
    input.statusCode,
    input.latencyMs,
    input.isSuccess,
    input.failureReason,
  ];

  const result = await query<HealthCheckRow>(sql, params);
  if (result.rows.length === 0) return null;
  return mapRowToCheck(result.rows[0]);
}

export async function getRecentChecks(serviceId: string, limit = 50): Promise<HealthCheckResult[]> {
  const sql = `
    SELECT
      id,
      service_id,
      check_timestamp,
      status_code,
      latency_ms,
      is_success,
      failure_reason,
      created_at
    FROM health_check_results
    WHERE service_id = $1
    ORDER BY check_timestamp DESC
    LIMIT $2;
  `;

  const result = await query<HealthCheckRow>(sql, [serviceId, limit]);
  return result.rows.map(mapRowToCheck);
}

/**
 * Fetches health check telemetry within a lookback window, preserving all rows
 * when count <= targetPoints and evenly downsampling across the full window
 * (while retaining failures) when check volume is larger (e.g. 24h at 15s cadence).
 */
export async function getRecentChecksByWindow(
  serviceId: string,
  windowMinutes: number,
  targetPoints = 120
): Promise<HealthCheckResult[]> {
  const from = new Date(Date.now() - windowMinutes * 60_000);
  const clampedTarget = Math.min(Math.max(10, targetPoints), 250);
  const failureCap = 60;
  const hardCap = Math.max(clampedTarget + failureCap + 10, 250);

  const sql = `
    WITH windowed AS (
      SELECT
        id,
        service_id,
        check_timestamp,
        status_code,
        latency_ms,
        is_success,
        failure_reason,
        created_at,
        COUNT(*) OVER() AS total_rows,
        ROW_NUMBER() OVER (ORDER BY check_timestamp DESC) AS rn,
        SUM(CASE WHEN NOT is_success THEN 1 ELSE 0 END) OVER() AS total_failures,
        CASE WHEN NOT is_success
          THEN ROW_NUMBER() OVER (PARTITION BY is_success ORDER BY check_timestamp DESC)
          ELSE NULL
        END AS fail_rn
      FROM health_check_results
      WHERE service_id = $1
        AND check_timestamp >= $2
    )
    SELECT
      id,
      service_id,
      check_timestamp,
      status_code,
      latency_ms,
      is_success,
      failure_reason,
      created_at
    FROM windowed
    WHERE total_rows <= $3::int
       OR rn = 1
       OR rn = total_rows
       OR MOD((rn - 1)::int, GREATEST(1, FLOOR(total_rows::numeric / $3::int)::int)) = 0
       OR (
         NOT is_success AND (
           total_failures <= $4::int
           OR MOD((fail_rn - 1)::int, GREATEST(1, FLOOR(total_failures::numeric / $4::int)::int)) = 0
         )
       )
    ORDER BY check_timestamp DESC
    LIMIT $5;
  `;

  const result = await query<HealthCheckRow>(sql, [
    serviceId,
    from,
    clampedTarget,
    failureCap,
    hardCap,
  ]);
  return result.rows.map(mapRowToCheck);
}

export async function getChecksInWindow(
  serviceId: string,
  from: Date,
  to: Date
): Promise<HealthCheckResult[]> {
  const sql = `
    SELECT
      id,
      service_id,
      check_timestamp,
      status_code,
      latency_ms,
      is_success,
      failure_reason,
      created_at
    FROM health_check_results
    WHERE service_id = $1
      AND check_timestamp >= $2
      AND check_timestamp <= $3
    ORDER BY check_timestamp ASC;
  `;

  const result = await query<HealthCheckRow>(sql, [serviceId, from, to]);
  return result.rows.map(mapRowToCheck);
}
