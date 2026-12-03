const cad = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' });

export const money = (n: number): string => cad.format(Math.abs(n) < 0.005 ? 0 : n);
export const num = (n: number, digits = 1): string =>
  n.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const pct = (ratio: number | null): string => (ratio === null ? 'n/a' : `${num(ratio * 100)}%`);
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Today's date in Nova Scotia, regardless of the device timezone. */
export const todayISO = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Date arithmetic is done in UTC so daylight saving never shifts a day.
const toUTC = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
export const addDays = (iso: string, n: number): string => {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string): number => Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86400000);
/** 0 = Monday ... 6 = Sunday */
export const weekdayIndex = (iso: string): number => (toUTC(iso).getUTCDay() + 6) % 7;
export const dateLabel = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string =>
  toUTC(iso).toLocaleDateString('en-CA', { ...opts, timeZone: 'UTC' });
export const daysInMonth = (year: number, month0: number): number => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
