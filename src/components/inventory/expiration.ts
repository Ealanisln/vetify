import { formatDate } from '@/lib/utils/date-format';

const DAY_MS = 24 * 60 * 60 * 1000;

type DateValue = Date | string | null | undefined;

/*
 * An expiration date is a calendar day, captured with a date-only input and
 * stored as UTC midnight of that day. It has to be read back in UTC: in local
 * time, anyone west of UTC (all of Mexico) gets the day before.
 */

/** "5 ene 2027", the day that was captured; "-" when the product has none. */
export function formatExpirationDate(value: DateValue): string {
  if (!value) return '-';
  return formatDate(value, 'UTC');
}

/**
 * Whole calendar days from today (the user's local day) to the expiration day.
 * 0 means it expires today; negative means it already expired.
 */
export function daysUntilExpiration(value: Date | string, now: Date = new Date()): number {
  const expiration = new Date(value);
  const expirationDay = Date.UTC(
    expiration.getUTCFullYear(),
    expiration.getUTCMonth(),
    expiration.getUTCDate()
  );
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((expirationDay - today) / DAY_MS);
}

/** Label for the days left: "Vencido", "Vence hoy", "1 día", "15 días". */
export function expirationLabel(days: number): string {
  if (days < 0) return 'Vencido';
  if (days === 0) return 'Vence hoy';
  return days === 1 ? '1 día' : `${days} días`;
}
