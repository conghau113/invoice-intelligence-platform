import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate, formatMoney, formatNumber, formatPercent, formatUsdEstimate } from './format';

const NBSP = ' ';

describe('formatMoney', () => {
  it('formats VND by locale (0 decimals)', () => {
    expect(formatMoney(1234567, 'VND', 'vi')).toBe(`1.234.567${NBSP}₫`);
    expect(formatMoney(1234567, 'VND', 'en')).toBe('₫1,234,567');
  });
  it('treats USD amounts as cents (2 decimals)', () => {
    expect(formatMoney(123450, 'USD', 'en')).toBe('$1,234.50');
    expect(formatMoney(123450, 'USD', 'vi')).toBe(`1.234,50${NBSP}US$`);
  });
  it('keeps every digit for large and negative amounts', () => {
    expect(formatMoney(9007199254740991, 'USD', 'en')).toBe('$90,071,992,547,409.91');
    expect(formatMoney(-5, 'USD', 'en')).toBe('-$0.05');
    expect(formatMoney(0, 'VND', 'en')).toBe('₫0');
  });
  it.each([1.5, Number.NaN, 2 ** 53])('rejects %s (not a safe integer of minor units)', (v) => {
    expect(() => formatMoney(v, 'VND', 'en')).toThrow(RangeError);
  });
});

describe('formatNumber', () => {
  it('uses the locale separators', () => {
    expect(formatNumber(1234567.5, 'vi')).toBe('1.234.567,5');
    expect(formatNumber(1234567.5, 'en')).toBe('1,234,567.5');
  });
});

describe('formatDate', () => {
  // 17:30Z is already the next day in Ho Chi Minh (UTC+7): the zone is fixed, not the server's.
  it('formats a timestamptz in the app time zone', () => {
    expect(formatDate('2026-10-18T17:30:00Z', 'en')).toBe('Oct 19, 2026');
    expect(formatDate('2026-10-18T17:30:00Z', 'vi')).toBe('19 thg 10, 2026');
  });
  it('rejects non-dates', () => {
    expect(() => formatDate('not-a-date', 'en')).toThrow(RangeError);
  });
});

describe('formatPercent', () => {
  it('shows a ratio as a percentage with at most one decimal, by locale', () => {
    expect(formatPercent(0.935, 'en')).toBe('93.5%');
    expect(formatPercent(0.935, 'vi')).toBe('93,5%');
    expect(formatPercent(1, 'en')).toBe('100%');
    expect(formatPercent(0, 'en')).toBe('0%');
  });
});

describe('formatUsdEstimate', () => {
  it('keeps fractions of a cent', () => {
    expect(formatUsdEstimate(0.004504, 'en')).toBe('$0.0045');
    expect(formatUsdEstimate(0.004504, 'vi')).toBe(`0,0045${NBSP}US$`);
    expect(formatUsdEstimate(0, 'en')).toBe('$0.0000');
  });
});

describe('formatter reuse (T7.6: building an Intl formatter costs milliseconds)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds one DateTimeFormat for many dates with the same locale and options', () => {
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    const options = { dateStyle: 'full', timeStyle: 'long' } as const; // used nowhere else in this file
    const days = ['2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z', '2026-03-01T00:00:00Z'];
    const out = days.map((d) => formatDate(d, 'en', options));
    expect(new Set(out).size).toBe(3);
    expect(built).toHaveBeenCalledTimes(1);
  });

  it('never hands one call the formatter of other options or another locale', () => {
    const iso = '2026-10-18T17:30:00Z';
    const short = formatDate(iso, 'en');
    const long = formatDate(iso, 'en', { dateStyle: 'medium', timeStyle: 'short' });
    expect(short).toBe('Oct 19, 2026');
    expect(long).not.toBe(short);
    expect(formatDate(iso, 'vi')).toBe('19 thg 10, 2026');
    expect(formatMoney(100, 'USD', 'en')).toBe('$1.00');
    expect(formatMoney(100, 'VND', 'en')).toBe('₫100');
  });

  it('stays correct after many distinct currencies fill the cache', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (let i = 0; i < 300; i++) {
      const code = `X${letters[Math.floor(i / 26) % 26]}${letters[i % 26]}`;
      const fresh = new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
      expect(formatMoney(0, code, 'en')).toBe(fresh.format(0));
    }
    expect(formatMoney(1234567, 'VND', 'vi')).toBe(`1.234.567${NBSP}₫`);
  });
});
