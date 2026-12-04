export const STORES = ['Superstore Bridgewater', 'Walmart Bridgewater', 'Sobeys', 'Pharmasave', 'Other'] as const;
export type Store = (typeof STORES)[number];

export const CATEGORIES = [
  'Fuel / Gas',
  'Vehicle Maintenance & Tires',
  'Car Wash & Detailing',
  'Insulated Bags & Carts',
  'Phone & Data Plan',
  'Parking / Tolls',
  'Other',
] as const;
export type ExpenseCategory = (typeof CATEGORIES)[number];

export interface ShiftEntry {
  id: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM, earlier than start means past midnight
  activeHoursOverride?: number; // Instacart "active time" when it differs from the clock
  store: Store;
  batchCount: number;
  itemCount: number;
  batchPay: number;
  tips: number;
  boosts: number;
  adjustments: number; // may be negative
}

export interface MileageEntry {
  id: string;
  date: string;
  odometerStart: number;
  odometerEnd: number;
  destination: string;
  purpose: string;
}

export interface ExpenseEntry {
  id: string;
  date: string;
  category: ExpenseCategory;
  vendor: string;
  subtotal: number;
  hstRate: number; // percent, 0 when exempt
  hst: number;
  total: number;
  litres?: number;
  pricePerLitre?: number;
  odometer?: number; // reading at the pump
  fullTank?: boolean;
}

export type OffReason = 'none' | 'not-worth';

/** A day you were available but took nothing. The id is the date, so a day is marked once. */
export interface OffDay {
  id: string;
  date: string;
  reason: OffReason;
}

export interface YearOdometer {
  start: number | null;
  current: number | null;
}

export interface Settings {
  hstRate: number;
  dailyTarget: number;
  weeklyTarget: number;
  phoneBusinessPct: number;
  /** The car's consumption entered by hand, in L/100km. 0 means not set. */
  fuelL100: number;
  /** Pump price used with it, in $/L. 0 means use the average from receipts. */
  fuelPrice: number;
  hstRegistered: boolean;
  /** Batch check thresholds and time assumptions. */
  minHourly: number;
  minPerKm: number;
  minutesPerItem: number;
  driveSpeed: number; // km/h
  minutesPerOrder: number;
  odometers: Record<string, YearOdometer>;
}

export interface DayWeather {
  date: string;
  code: number;
  high: number;
  low: number;
  precipitation: number; // mm
  snowfall: number; // cm
  source: 'archive' | 'recent' | 'demo';
  fetchedOn: string;
}

export interface AppData {
  version: 1;
  shifts: ShiftEntry[];
  mileage: MileageEntry[];
  expenses: ExpenseEntry[];
  offdays: OffDay[];
  settings: Settings;
}

export type EntryKind = 'shift' | 'mileage' | 'expense';
export type AnyEntry = ShiftEntry | MileageEntry | ExpenseEntry;
