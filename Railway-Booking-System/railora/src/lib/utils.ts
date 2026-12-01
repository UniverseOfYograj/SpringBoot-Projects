/**
 * Utility helpers.
 */

/**
 * Joins class name strings, filtering falsy values.
 * Keeps the bundle lean — no external clsx dependency needed at this stage.
 */
export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Formats a LocalDate string (YYYY-MM-DD) to a human-readable label.
 * @example "2026-10-26" → "26 Oct 2026"
 */
export function formatJourneyDate(isoDate: string): string {
  const date = new Date(isoDate + 'T00:00:00');
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Formats a LocalTime string (HH:mm:ss) to HH:MM display.
 * @example "08:30:00" → "08:30"
 */
export function formatTime(time: string | null | undefined): string {
  if (!time) return '—';
  return time.substring(0, 5);
}

/**
 * Formats an INR amount from a BigDecimal string.
 * @example "500.00" → "₹500"
 */
export function formatCurrency(amount: number | string | null | undefined): string {
  if (amount == null) return '—';
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

/**
 * Returns today's calendar date in local timezone as YYYY-MM-DD.
 * Avoids the UTC-split bug near midnight.
 */
export function getTodayDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Safely parses a UTC hold expiry timestamp (ISO-8601 string).
 * If the string lacks timezone indicator (Z or offset), treats it as UTC to avoid local timezone offset drift.
 * Returns epoch milliseconds, or null if invalid/empty.
 */
export function parseHoldExpiry(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  const trimmed = expiresAt.trim();
  if (!trimmed) return null;
  const hasTimezone = trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed);
  const normalized = hasTimezone ? trimmed : `${trimmed}Z`;
  const time = new Date(normalized).getTime();
  return isNaN(time) ? null : time;
}
