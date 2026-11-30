// Pure Intl helpers (no React). Money is integer minor units; dates are ISO 8601 / timestamptz.
import { TIME_ZONE } from './time-zone';

const BCP47: Record<string, string> = { vi: 'vi-VN', en: 'en-US' };
const tag = (locale: string) => BCP47[locale] ?? locale;

/**
 * Building an Intl formatter is the expensive part (ICU loads locale and time zone data); using one
 * is cheap. Measured in Chromium (T7.6): 20 new DateTimeFormat cost 46-70 ms, reusing one 0.1 ms.
 * The notification list formats a date per row on the click that opens it, which pushed that
 * interaction's INP past 200 ms. Formatters are immutable, so one per (kind, locale, options) is
 * shared. The keys come from code, except the currency code of an invoice; the size cap keeps a
 * stream of odd currencies from growing the map without bound.
 */
const MAX_FORMATTERS = 200;
const formatters = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

function cached<T extends Intl.DateTimeFormat | Intl.NumberFormat>(key: string, make: () => T): T {
  const hit = formatters.get(key);
  if (hit !== undefined) return hit as T;
  if (formatters.size >= MAX_FORMATTERS) formatters.clear();
  const made = make();
  formatters.set(key, made);
  return made;
}

const numberFormat = (locale: string, options: Intl.NumberFormatOptions = {}) =>
  cached(
    `n|${locale}|${JSON.stringify(options)}`,
    () => new Intl.NumberFormat(tag(locale), options),
  );

const dateFormat = (locale: string, options: Intl.DateTimeFormatOptions) =>
  cached(
    `d|${locale}|${JSON.stringify(options)}`,
    () => new Intl.DateTimeFormat(tag(locale), options),
  );

export function formatNumber(value: number, locale: string): string {
  return numberFormat(locale).format(value);
}

/** `minor` = smallest unit: VND has 0 decimals (1234567 = 1.234.567 ₫), USD has 2 (123450 = $1,234.50). */
export function formatMoney(minor: number, currency: string, locale: string): string {
  if (!Number.isSafeInteger(minor))
    throw new RangeError('money must be a safe integer of minor units');
  const nf = numberFormat(locale, { style: 'currency', currency });
  const digits = nf.resolvedOptions().maximumFractionDigits ?? 0;
  // Decimal string, not minor / 10 ** digits: a double loses the last cents above ~2^53 / 100.
  const abs = String(Math.abs(minor)).padStart(digits + 1, '0');
  const cut = abs.length - digits;
  const decimal = `${minor < 0 ? '-' : ''}${abs.slice(0, cut)}${digits > 0 ? `.${abs.slice(cut)}` : ''}`;
  return nf.format(decimal as `${number}`); // Intl formats numeric strings exactly
}

export function formatDate(
  iso: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new RangeError('invalid ISO 8601 date');
  return dateFormat(locale, { ...options, timeZone: TIME_ZONE }).format(date);
}

/** A share between 0 and 1 as a percentage, at most one decimal (0.935 -> 93.5%). */
export function formatPercent(ratio: number, locale: string): string {
  return numberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(ratio);
}

/**
 * A measured USD estimate such as the cost of one model call (0.0045). Not invoice money, which
 * is integer minor units (formatMoney): a fraction of a cent is the point here, so 4 decimals.
 */
export function formatUsdEstimate(usd: number, locale: string): string {
  return numberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(usd);
}
