import type { ServiceEnvironment } from '../types';

export interface ParsedServiceDraft {
  name?: string;
  baseUrl?: string;
  healthCheckPath?: string;
  environment?: ServiceEnvironment;
  checkIntervalSeconds?: number;
  timeoutMs?: number;
  isEnabled?: boolean;
  matchedFields: string[];
}

function normalizeEnv(raw: string): ServiceEnvironment | undefined {
  const clean = raw.trim().toLowerCase().replace(/^`|`$/g, '');
  if (clean === 'prod' || clean === 'production') return 'production';
  if (clean === 'stage' || clean === 'staging') return 'staging';
  if (clean === 'dev' || clean === 'development') return 'development';
  return undefined;
}

function normalizeBool(raw: string): boolean | undefined {
  const clean = raw.trim().toLowerCase().replace(/^`|`$/g, '');
  if (['true', '1', 'yes', 'y', 'active', 'enabled', 'on'].includes(clean)) return true;
  if (['false', '0', 'no', 'n', 'paused', 'disabled', 'off'].includes(clean)) return false;
  return undefined;
}

function parseDurationSeconds(raw: string): number | undefined {
  const clean = raw.trim().toLowerCase().replace(/^`|`$/g, '');
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes)?$/);
  if (!match) return undefined;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  const unit = match[2] || 's';
  if (unit === 'ms') return Math.max(5, Math.min(86400, Math.round(val / 1000)));
  if (unit.startsWith('m')) return Math.max(5, Math.min(86400, Math.round(val * 60)));
  return Math.max(5, Math.min(86400, Math.round(val)));
}

function parseDurationMs(raw: string): number | undefined {
  const clean = raw.trim().toLowerCase().replace(/^`|`$/g, '');
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds)?$/);
  if (!match) return undefined;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return undefined;
  const unit = match[2] || 'ms';
  const ms = unit === 'ms' ? val : val * 1000;
  return Math.max(100, Math.min(60000, Math.round(ms)));
}

function splitUrl(rawUrl: string): { origin: string; path: string } | null {
  const cleaned = rawUrl.trim().replace(/^[`'"(<]+|[`'"),;>]+$/g, '');
  try {
    const u = new URL(cleaned);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const path = `${u.pathname || '/'}${u.search || ''}`;
    return { origin: u.origin, path };
  } catch {
    return null;
  }
}

function deriveNameFromUrl(origin: string): string {
  try {
    const host = new URL(origin).hostname.replace(/^www\./i, '');
    const core = host.split('.').slice(0, -1).join(' ') || host;
    const formatted = core
      .split(/[-_.\s]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
    return formatted || host;
  } catch {
    return '';
  }
}

function recordFields(draft: Omit<ParsedServiceDraft, 'matchedFields'>): ParsedServiceDraft {
  const matchedFields: string[] = [];
  if (draft.name) matchedFields.push('Name');
  if (draft.baseUrl) matchedFields.push('Base URL');
  if (draft.healthCheckPath) matchedFields.push('Path');
  if (draft.environment) matchedFields.push('Environment');
  if (draft.checkIntervalSeconds !== undefined) matchedFields.push('Interval');
  if (draft.timeoutMs !== undefined) matchedFields.push('Timeout');
  if (draft.isEnabled !== undefined) matchedFields.push('Enabled');
  return { ...draft, matchedFields };
}

/**
 * Parses freeform pasted service metadata into Service Registry form values.
 * Supports key:value / KEY=VALUE lines, JSON objects, pipe-delimited / Markdown
 * table rows, cURL commands, or standalone HTTP(S) URLs.
 */
export function parseServiceText(input: string): ParsedServiceDraft {
  const trimmed = input.trim();
  if (!trimmed) return { matchedFields: [] };

  const draft: Omit<ParsedServiceDraft, 'matchedFields'> = {};

  // 1. Try JSON payload first
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const str = (keys: string[]): string | undefined => {
        for (const k of keys) {
          if (typeof obj[k] === 'string' && obj[k].trim()) return (obj[k] as string).trim();
        }
        return undefined;
      };
      const num = (keys: string[]): number | undefined => {
        for (const k of keys) {
          if (typeof obj[k] === 'number' && Number.isFinite(obj[k])) return obj[k] as number;
          if (typeof obj[k] === 'string') {
            const parsed = Number(obj[k]);
            if (Number.isFinite(parsed)) return parsed;
          }
        }
        return undefined;
      };

      const rawName = str(['name', 'serviceName', 'displayName', 'title', 'service']);
      if (rawName) draft.name = rawName;

      const rawBase = str(['baseUrl', 'base_url', 'url', 'endpoint', 'target']);
      const explicitPath = str(['healthCheckPath', 'health_check_path', 'path']);
      if (rawBase) {
        const parts = splitUrl(rawBase);
        if (parts) {
          draft.baseUrl = parts.origin;
          if (!explicitPath) draft.healthCheckPath = parts.path;
        }
      }
      if (explicitPath) {
        draft.healthCheckPath = explicitPath.startsWith('/') ? explicitPath : `/${explicitPath}`;
      }

      const rawEnv = str(['environment', 'env']);
      if (rawEnv) draft.environment = normalizeEnv(rawEnv);

      const rawInterval = num(['checkIntervalSeconds', 'check_interval_seconds', 'interval', 'checkInterval']);
      if (rawInterval !== undefined && rawInterval > 0) {
        draft.checkIntervalSeconds = Math.max(5, Math.min(86400, Math.round(rawInterval)));
      }

      const rawTimeout = num(['timeoutMs', 'timeout_ms', 'timeout']);
      if (rawTimeout !== undefined && rawTimeout > 0) {
        draft.timeoutMs = Math.max(100, Math.min(60000, Math.round(rawTimeout)));
      }

      if (typeof obj.isEnabled === 'boolean') draft.isEnabled = obj.isEnabled;
      else if (typeof obj.is_enabled === 'boolean') draft.isEnabled = obj.is_enabled;
      else if (typeof obj.enabled === 'boolean') draft.isEnabled = obj.enabled;

      if (!draft.name && draft.baseUrl) {
        draft.name = deriveNameFromUrl(draft.baseUrl);
      }
      return recordFields(draft);
    } catch {
      // Fall through to text parsers if malformed JSON
    }
  }

  // 2. Try pipe-delimited or Markdown table row
  const firstNonEmptyLine =
    trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !/^\|?[\s:-]+\|/.test(l)) ?? '';

  if (firstNonEmptyLine.includes('|')) {
    const rawCells = firstNonEmptyLine
      .split('|')
      .map((c) => c.trim().replace(/^`|`$/g, ''))
      .filter((c) => c.length > 0);
    const cells = rawCells.length > 1 && /^\d+$/.test(rawCells[0]) ? rawCells.slice(1) : rawCells;
    const urlIdx = cells.findIndex((c) => /^https?:\/\//i.test(c));

    if (urlIdx !== -1) {
      const urlParts = splitUrl(cells[urlIdx]);
      if (urlParts) {
        draft.baseUrl = urlParts.origin;
        draft.healthCheckPath = urlParts.path;
      }
      if (urlIdx > 0 && cells[urlIdx - 1]) {
        draft.name = cells[urlIdx - 1];
      }

      const tailNumbers: number[] = [];
      for (const cell of cells.slice(urlIdx + 1)) {
        if (cell.startsWith('/')) {
          draft.healthCheckPath = cell;
          continue;
        }
        const env = normalizeEnv(cell);
        if (env && !draft.environment) {
          draft.environment = env;
          continue;
        }
        const boolVal = normalizeBool(cell);
        if (boolVal !== undefined && draft.isEnabled === undefined && !/^\d+$/.test(cell)) {
          draft.isEnabled = boolVal;
          continue;
        }
        if (/^\d+$/.test(cell)) {
          tailNumbers.push(Number(cell));
        }
      }

      if (tailNumbers.length >= 1) {
        draft.checkIntervalSeconds = Math.max(5, Math.min(86400, tailNumbers[0]));
      }
      if (tailNumbers.length >= 2) {
        draft.timeoutMs = Math.max(100, Math.min(60000, tailNumbers[1]));
      }

      if (!draft.name && draft.baseUrl) {
        draft.name = deriveNameFromUrl(draft.baseUrl);
      }
      return recordFields(draft);
    }
  }

  // 3. Key:Value / KEY=VALUE lines (skipping split only on URL protocol colons)
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let explicitUrlSplit = false;
  let explicitPathValue: string | undefined;

  for (const line of lines) {
    if (/^https?:\/\//i.test(line)) continue;
    const kvMatch = line.match(/^([A-Za-z][A-Za-z0-9_\s-]{0,30})\s*[:=]\s*(.+)$/);
    if (!kvMatch) continue;
    const rawKey = kvMatch[1].trim().toLowerCase().replace(/[\s-]+/g, '_');
    const rawVal = kvMatch[2].trim().replace(/^['"`]|['"`]$/g, '');

    if (['name', 'service', 'service_name', 'display_name', 'title'].includes(rawKey)) {
      draft.name = rawVal;
    } else if (['url', 'endpoint', 'target', 'base_url', 'baseurl', 'host'].includes(rawKey)) {
      const parts = splitUrl(rawVal);
      if (parts) {
        draft.baseUrl = parts.origin;
        if (!explicitPathValue) {
          draft.healthCheckPath = parts.path;
        }
        explicitUrlSplit = true;
      }
    } else if (['path', 'endpoint_path', 'health_path', 'health_check_path', 'healthcheckpath', 'route'].includes(rawKey)) {
      explicitPathValue = rawVal.startsWith('/') ? rawVal : `/${rawVal}`;
      draft.healthCheckPath = explicitPathValue;
    } else if (['env', 'environment', 'scope', 'environment_scope'].includes(rawKey)) {
      const env = normalizeEnv(rawVal);
      if (env) draft.environment = env;
    } else if (['interval', 'check_interval', 'check_interval_seconds', 'cadence', 'every'].includes(rawKey)) {
      const sec = parseDurationSeconds(rawVal);
      if (sec !== undefined) draft.checkIntervalSeconds = sec;
    } else if (['timeout', 'timeout_ms', 'timeoutms'].includes(rawKey)) {
      const ms = parseDurationMs(rawVal);
      if (ms !== undefined) draft.timeoutMs = ms;
    } else if (['enabled', 'is_enabled', 'isenabled', 'active', 'status'].includes(rawKey)) {
      const b = normalizeBool(rawVal);
      if (b !== undefined) draft.isEnabled = b;
    }
  }

  // 4. Fallback: extract first HTTP(S) URL anywhere (e.g. plain URL or cURL command)
  if (!explicitUrlSplit) {
    const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>`]+/i);
    if (urlMatch) {
      const parts = splitUrl(urlMatch[0]);
      if (parts) {
        draft.baseUrl = parts.origin;
        if (!explicitPathValue) {
          draft.healthCheckPath = parts.path;
        }
      }
    }
  }

  if (!draft.name && draft.baseUrl) {
    draft.name = deriveNameFromUrl(draft.baseUrl);
  }

  return recordFields(draft);
}
