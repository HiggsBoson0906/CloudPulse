export type TimezoneId = 'IST' | 'UTC' | 'GMT' | 'EST' | 'PST' | 'JST' | 'LOCAL';

export interface TimezoneOption {
  id: TimezoneId;
  label: string;
  fullName: string;
  iana?: string;
}

export const TIMEZONE_OPTIONS: readonly TimezoneOption[] = [
  { id: 'IST', label: 'IST', fullName: 'India Standard Time (UTC+05:30)', iana: 'Asia/Kolkata' },
  { id: 'UTC', label: 'UTC', fullName: 'Coordinated Universal Time', iana: 'UTC' },
  { id: 'GMT', label: 'GMT', fullName: 'Greenwich Mean Time', iana: 'Etc/GMT' },
  { id: 'EST', label: 'EST', fullName: 'US Eastern Time', iana: 'America/New_York' },
  { id: 'PST', label: 'PST', fullName: 'US Pacific Time', iana: 'America/Los_Angeles' },
  { id: 'JST', label: 'JST', fullName: 'Japan Standard Time', iana: 'Asia/Tokyo' },
  { id: 'LOCAL', label: 'Local', fullName: 'Browser Local Time' },
] as const;

const STORAGE_KEY = 'cloudpulse_timezone';

export function getSavedTimezone(): TimezoneId {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY) as TimezoneId | null;
      if (saved && TIMEZONE_OPTIONS.some((tz) => tz.id === saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'IST';
}

export function saveTimezone(tz: TimezoneId): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, tz);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getTimezoneOption(tzId: TimezoneId): TimezoneOption {
  return TIMEZONE_OPTIONS.find((t) => t.id === tzId) ?? TIMEZONE_OPTIONS[0];
}

export function formatClockTime(date: Date, tzId: TimezoneId): string {
  const opt = getTimezoneOption(tzId);
  try {
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: opt.iana,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    return `${timeStr} ${opt.label}`;
  } catch {
    return `${date.toLocaleTimeString([], { hour12: false })} ${opt.label}`;
  }
}

export function formatTimeInTz(input: string | Date, tzId: TimezoneId): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const opt = getTimezoneOption(tzId);
  try {
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: opt.iana,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    return `${timeStr} ${opt.label}`;
  } catch {
    return date.toLocaleTimeString();
  }
}

export function formatDateTimeInTz(input: string | Date, tzId: TimezoneId): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const opt = getTimezoneOption(tzId);
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: opt.iana,
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted} ${opt.label}`;
  } catch {
    return date.toLocaleString();
  }
}
