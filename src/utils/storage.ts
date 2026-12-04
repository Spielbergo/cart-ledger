import type { AppData, Settings } from '../types';
import { CATEGORIES, STORES } from '../types';

export const defaultSettings: Settings = {
  hstRate: 14,
  dailyTarget: 100,
  weeklyTarget: 500,
  phoneBusinessPct: 50,
  fuelL100: 0,
  fuelPrice: 0,
  minHourly: 20,
  minPerKm: 1,
  minutesPerItem: 1.5,
  driveSpeed: 45,
  minutesPerOrder: 10,
  hstRegistered: false,
  odometers: {},
};

export const emptyData = (): AppData => ({ version: 1, shifts: [], mileage: [], expenses: [], offdays: [], settings: { ...defaultSettings, odometers: {} } });

type Check = (v: unknown) => boolean;
const str: Check = (v) => typeof v === 'string';
// Ids become Firestore document names, so slashes and dots are not allowed.
const id: Check = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const n: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const date: Check = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const optional = (c: Check): Check => (v) => v === undefined || c(v);

function rows(value: unknown, name: string, shape: Record<string, Check>): any[] {
  if (!Array.isArray(value)) throw new Error(`Backup is missing the ${name} list.`);
  value.forEach((row, i) => {
    for (const [key, check] of Object.entries(shape)) {
      if (!row || !check(row[key])) throw new Error(`Invalid ${key} in ${name} row ${i + 1}.`);
    }
  });
  return value;
}

/** Validates a cloud or imported object. Throws with a readable message. */
export function parseData(raw: unknown): AppData {
  const o = raw as any;
  if (!o || o.version !== 1) throw new Error('This is not a CartLedger version 1 backup.');
  const s = o.settings ?? {};
  const settings: Settings = { ...defaultSettings, odometers: {} };
  for (const key of ['hstRate', 'dailyTarget', 'weeklyTarget', 'phoneBusinessPct', 'fuelL100', 'fuelPrice', 'minHourly', 'minPerKm', 'minutesPerItem', 'driveSpeed', 'minutesPerOrder'] as const) if (n(s[key])) settings[key] = s[key];
  settings.hstRegistered = s.hstRegistered === true;
  for (const [year, v] of Object.entries<any>(s.odometers ?? {})) {
    settings.odometers[year] = { start: n(v?.start) ? v.start : null, current: n(v?.current) ? v.current : null };
  }
  return {
    version: 1,
    settings,
    shifts: rows(o.shifts, 'shifts', {
      id, date, startTime: str, endTime: str, activeHoursOverride: optional(n), store: (v) => (STORES as readonly unknown[]).includes(v),
      batchCount: n, itemCount: n, batchPay: n, tips: n, boosts: n, adjustments: n,
    }),
    // Backups made before this feature have no list.
    offdays: rows(o.offdays ?? [], 'offdays', { id, date, reason: (v) => v === 'none' || v === 'not-worth' }),
    mileage: rows(o.mileage, 'mileage', { id, date, odometerStart: n, odometerEnd: n, destination: str, purpose: str }),
    expenses: rows(o.expenses, 'expenses', {
      id, date, category: (v) => (CATEGORIES as readonly unknown[]).includes(v), vendor: str, subtotal: n, hstRate: n, hst: n, total: n,
      litres: optional(n), pricePerLitre: optional(n), odometer: optional(n),
    }),
  };
}

export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
