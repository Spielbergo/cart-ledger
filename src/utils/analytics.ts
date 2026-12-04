import type { AppData, DayWeather, ExpenseCategory, ExpenseEntry, MileageEntry, ShiftEntry } from '../types';
import { STORES } from '../types';
import { addDays, daysInMonth, weekdayIndex } from './format';
import { isWet } from './weather';

export const CRA_RATE_FIRST = 0.73;
export const CRA_RATE_AFTER = 0.67;
export const CRA_TIER_KM = 5000;

const VEHICLE: ExpenseCategory[] = ['Fuel / Gas', 'Vehicle Maintenance & Tires', 'Car Wash & Detailing'];
export const isVehicle = (c: ExpenseCategory): boolean => VEHICLE.includes(c);

const sum = <T,>(items: T[], f: (t: T) => number): number => items.reduce((a, t) => a + f(t), 0);
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export function shiftHours(s: Pick<ShiftEntry, 'startTime' | 'endTime' | 'activeHoursOverride'>): number {
  if (s.activeHoursOverride && s.activeHoursOverride > 0) return s.activeHoursOverride;
  if (!s.startTime || !s.endTime) return 0;
  const mins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  return ((mins(s.endTime) - mins(s.startTime) + 1440) % 1440) / 60;
}

export const shiftGross = (s: Pick<ShiftEntry, 'batchPay' | 'tips' | 'boosts' | 'adjustments'>): number =>
  s.batchPay + s.tips + s.boosts + s.adjustments;
export const tripKm = (m: MileageEntry): number => Math.max(0, m.odometerEnd - m.odometerStart);

export interface YearContext {
  year: string;
  businessKm: number;
  totalKm: number | null;
  businessPct: number | null;
  vehicleCost: number;
  /** Vehicle running cost per km driven, which is also true cost per business km. */
  vehicleCostPerKm: number;
  fuelCostPerBusinessKm: number | null;
  /** Set when fuel cost comes from the hand-entered consumption instead of receipts. */
  fuelEstimate: { l100: number; price: number } | null;
  odometerWarning: string | null;
}

/** Amount that counts as a cost. Registrants recover HST as an input tax credit, so it is excluded for them. */
export const costOf = (e: ExpenseEntry, registered: boolean): number => (registered ? e.total - e.hst : e.total);

export function yearContext(data: AppData, year: string): YearContext {
  const trips = data.mileage.filter((m) => m.date.startsWith(year));
  const expenses = data.expenses.filter((e) => e.date.startsWith(year));
  const businessKm = sum(trips, tripKm);
  const odo = data.settings.odometers[year];
  const latest = Math.max(
    odo?.current ?? 0,
    ...trips.map((t) => t.odometerEnd),
    ...expenses.map((e) => e.odometer ?? 0),
  );
  const totalKm = odo?.start != null && latest > odo.start ? latest - odo.start : null;
  let odometerWarning: string | null = null;
  if (totalKm === null) odometerWarning = `Enter your ${year} start and current odometer on the Tax tab to get an exact business-use percentage.`;
  else if (businessKm > totalKm + 0.5) odometerWarning = 'Logged business km exceed total km. Check your odometer readings.';
  const businessPct = totalKm === null ? null : Math.min(1, businessKm / totalKm);
  const registered = data.settings.hstRegistered;
  const vehicleCost = sum(expenses.filter((e) => isVehicle(e.category)), (e) => costOf(e, registered));
  const fuelCost = sum(expenses.filter((e) => e.category === 'Fuel / Gas'), (e) => costOf(e, registered));
  // Without total km we cannot split personal driving, so no per-km vehicle cost is guessed.
  const denominator = totalKm === null ? null : Math.max(totalKm, businessKm);
  const actualPerKm = denominator ? vehicleCost / denominator : 0;
  // With a hand-entered consumption, fuel is costed per km driven. Receipts then only supply the price.
  const litres = sum(expenses.filter((e) => e.category === 'Fuel / Gas' && e.litres), (e) => e.litres as number);
  const litreCost = sum(expenses.filter((e) => e.category === 'Fuel / Gas' && e.litres), (e) => costOf(e, registered));
  const { fuelL100, fuelPrice, hstRate } = data.settings;
  const price = fuelPrice > 0 ? fuelPrice / (registered ? 1 + hstRate / 100 : 1) : litres > 0 ? litreCost / litres : 0;
  const fuelEstimate = fuelL100 > 0 && price > 0 ? { l100: fuelL100, price } : null;
  const estimatedFuelPerKm = fuelEstimate ? (fuelEstimate.l100 / 100) * fuelEstimate.price : 0;
  const otherPerKm = denominator ? (vehicleCost - fuelCost) / denominator : 0;
  return {
    year,
    businessKm,
    totalKm,
    businessPct,
    vehicleCost,
    vehicleCostPerKm: fuelEstimate ? estimatedFuelPerKm + otherPerKm : actualPerKm,
    fuelCostPerBusinessKm: fuelEstimate ? estimatedFuelPerKm : denominator && fuelCost > 0 ? fuelCost / denominator : null,
    fuelEstimate,
    odometerWarning,
  };
}

/** Business share of a non-vehicle expense. */
export function directCost(e: ExpenseEntry, data: AppData): number {
  if (isVehicle(e.category)) return 0;
  const base = costOf(e, data.settings.hstRegistered);
  return e.category === 'Phone & Data Plan' ? (base * data.settings.phoneBusinessPct) / 100 : base;
}

export interface DaySummary {
  date: string;
  gross: number;
  tips: number;
  batchPay: number;
  hours: number;
  batches: number;
  items: number;
  km: number;
  cost: number;
  net: number;
}

/**
 * Daily net = gross, minus business km x the year's vehicle cost per km, minus the business share of
 * other expenses paid that day. This stops one fill-up from making a single day look like a loss.
 */
export function buildDays(data: AppData): Map<string, DaySummary> {
  const days = new Map<string, DaySummary>();
  const contexts = new Map<string, YearContext>();
  const ctx = (date: string) => {
    const y = date.slice(0, 4);
    let c = contexts.get(y);
    if (!c) contexts.set(y, (c = yearContext(data, y)));
    return c;
  };
  const day = (date: string) => {
    let d = days.get(date);
    if (!d) days.set(date, (d = { date, gross: 0, tips: 0, batchPay: 0, hours: 0, batches: 0, items: 0, km: 0, cost: 0, net: 0 }));
    return d;
  };
  for (const s of data.shifts) {
    const d = day(s.date);
    d.gross += shiftGross(s);
    d.tips += s.tips;
    d.batchPay += s.batchPay;
    d.hours += shiftHours(s);
    d.batches += s.batchCount;
    d.items += s.itemCount;
  }
  for (const m of data.mileage) {
    const d = day(m.date);
    d.km += tripKm(m);
    d.cost += tripKm(m) * ctx(m.date).vehicleCostPerKm;
  }
  for (const e of data.expenses) day(e.date).cost += directCost(e, data);
  for (const d of days.values()) d.net = d.gross - d.cost;
  return days;
}

export interface GroupStat {
  label: string;
  count: number;
  avgGross: number;
  avgNet: number;
  hourly: number | null;
  netHourly: number | null;
  tipPct: number | null; // tips / gross
  tipToBatch: number | null;
}

/** Splits a day's cost between its shifts in proportion to gross. */
export function shiftNet(s: ShiftEntry, days: Map<string, DaySummary>): number {
  const d = days.get(s.date);
  const g = shiftGross(s);
  if (!d) return g;
  return g - (d.gross > 0 ? d.cost * (g / d.gross) : 0);
}

function stat(label: string, shifts: ShiftEntry[], days: Map<string, DaySummary>, count: number): GroupStat {
  const gross = sum(shifts, shiftGross);
  const net = sum(shifts, (s) => shiftNet(s, days));
  const tips = sum(shifts, (s) => s.tips);
  const timed = shifts.filter((s) => shiftHours(s) > 0);
  const hours = sum(timed, shiftHours);
  return {
    label,
    count,
    avgGross: count ? gross / count : 0,
    avgNet: count ? net / count : 0,
    hourly: ratio(sum(timed, shiftGross), hours),
    netHourly: ratio(sum(timed, (s) => shiftNet(s, days)), hours),
    tipPct: ratio(tips, gross),
    tipToBatch: ratio(tips, sum(shifts, (s) => s.batchPay)),
  };
}

const uniqueDates = (shifts: ShiftEntry[]) => new Set(shifts.map((s) => s.date)).size;
const ranked = (stats: GroupStat[]) => [...stats].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || b.avgNet - a.avgNet);

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Averages per worked day. */
export function byWeekday(data: AppData, days: Map<string, DaySummary>): GroupStat[] {
  return ranked(
    WEEKDAYS.map((label, i) => {
      const list = data.shifts.filter((s) => weekdayIndex(s.date) === i);
      return stat(label, list, days, uniqueDates(list));
    }),
  );
}

/** Averages per shift, bucketed by start time. */
export function byWindow(data: AppData, days: Map<string, DaySummary>): GroupStat[] {
  const windows: [string, (h: number) => boolean][] = [
    ['Morning (4am to noon)', (h) => h >= 4 && h < 12],
    ['Afternoon (noon to 5pm)', (h) => h >= 12 && h < 17],
    ['Evening (5pm to 4am)', (h) => h >= 17 || h < 4],
  ];
  return windows.map(([label, test]) => {
    const list = data.shifts.filter((s) => s.startTime && test(Number(s.startTime.slice(0, 2))));
    return stat(label, list, days, list.length);
  });
}

export function byStore(data: AppData, days: Map<string, DaySummary>): GroupStat[] {
  return STORES.map((store) => {
    const list = data.shifts.filter((s) => s.store === store);
    return stat(store, list, days, list.length);
  })
    .filter((s) => s.count > 0)
    .sort((a, b) => b.avgGross - a.avgGross);
}

export function byWeather(data: AppData, days: Map<string, DaySummary>, weather: Record<string, DayWeather>): GroupStat[] {
  return [
    ['Clear / Dry', false],
    ['Rain / Snow', true],
  ].map(([label, wet]) => {
    const list = data.shifts.filter((s) => weather[s.date] && isWet(weather[s.date]) === wet);
    return stat(label as string, list, days, uniqueDates(list));
  });
}

export interface Pacing {
  todayNet: number;
  weekNet: number;
  monthNet: number;
  projectedMonth: number;
  workStreak: number;
  targetStreak: number;
}

export function pacing(data: AppData, days: Map<string, DaySummary>, today: string): Pacing {
  const net = (d: string) => days.get(d)?.net ?? 0;
  const weekStart = addDays(today, -weekdayIndex(today));
  let weekNet = 0;
  for (let d = weekStart; d <= today; d = addDays(d, 1)) weekNet += net(d);
  const month = today.slice(0, 7);
  const monthNet = sum([...days.values()].filter((d) => d.date.startsWith(month) && d.date <= today), (d) => d.net);
  const elapsed = Number(today.slice(8));
  const total = daysInMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1);
  // A streak stays alive until a full day passes without meeting the rule.
  // Marked no-delivery days neither count nor break it.
  const off = new Set(data.offdays.map((o) => o.date));
  const streak = (met: (d: string) => boolean) => {
    let d = met(today) ? today : addDays(today, -1);
    let n = 0;
    while (met(d) || off.has(d)) {
      if (met(d)) n++;
      d = addDays(d, -1);
    }
    return n;
  };
  return {
    todayNet: net(today),
    weekNet,
    monthNet,
    projectedMonth: (monthNet / elapsed) * total,
    workStreak: streak((d) => (days.get(d)?.gross ?? 0) > 0),
    targetStreak: data.settings.dailyTarget > 0 ? streak((d) => net(d) >= data.settings.dailyTarget) : 0,
  };
}

/** Fill-to-fill method: litres added after one full tank, up to the next full tank, over the km between them. */
export function fuelEfficiency(expenses: ExpenseEntry[]): { l100: number; km: number; litres: number } | null {
  const fills = expenses
    .filter((e) => e.category === 'Fuel / Gas' && e.litres && e.odometer)
    .sort((a, b) => (a.odometer as number) - (b.odometer as number));
  let anchor: number | null = null;
  let pending = 0;
  let km = 0;
  let litres = 0;
  for (const f of fills) {
    if (anchor !== null) pending += f.litres as number;
    if (f.fullTank) {
      if (anchor !== null && (f.odometer as number) > anchor) {
        km += (f.odometer as number) - anchor;
        litres += pending;
      }
      anchor = f.odometer as number;
      pending = 0;
    }
  }
  return km > 0 ? { l100: (litres / km) * 100, km, litres } : null;
}

export const perKmBenchmark = (km: number): number =>
  Math.min(km, CRA_TIER_KM) * CRA_RATE_FIRST + Math.max(0, km - CRA_TIER_KM) * CRA_RATE_AFTER;

export function taxSummary(data: AppData, year: string) {
  const ctx = yearContext(data, year);
  const shifts = data.shifts.filter((s) => s.date.startsWith(year));
  const expenses = data.expenses.filter((e) => e.date.startsWith(year));
  const registered = data.settings.hstRegistered;
  const vehicleDeduction = ctx.businessPct === null ? null : ctx.vehicleCost * ctx.businessPct;
  const otherDeduction = sum(expenses, (e) => directCost(e, data));
  const gross = sum(shifts, shiftGross);
  const byCategory = new Map<ExpenseCategory, { total: number; hst: number }>();
  for (const e of expenses) {
    const row = byCategory.get(e.category) ?? { total: 0, hst: 0 };
    row.total += e.total;
    row.hst += e.hst;
    byCategory.set(e.category, row);
  }
  return {
    ctx,
    gross,
    expenseTotal: sum(expenses, (e) => e.total),
    hstPaid: sum(expenses, (e) => e.hst),
    registered,
    vehicleDeduction,
    otherDeduction,
    netEstimate: gross - otherDeduction - (vehicleDeduction ?? 0),
    benchmark: perKmBenchmark(ctx.businessKm),
    byCategory,
  };
}

/** Net, gross, hours and km for each of the last `count` weeks (Monday start), oldest first. */
export function weeklyTrend(days: Map<string, DaySummary>, today: string, count = 12) {
  const thisMonday = addDays(today, -weekdayIndex(today));
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(thisMonday, -7 * (count - 1 - i));
    const week = Array.from({ length: 7 }, (_, d) => days.get(addDays(start, d))).filter((d): d is DaySummary => Boolean(d));
    const hours = sum(week, (d) => d.hours);
    return { start, net: sum(week, (d) => d.net), gross: sum(week, (d) => d.gross), hours, netHourly: ratio(sum(week.filter((d) => d.hours > 0), (d) => d.net), hours) };
  });
}

/** Earnings by source for the latest months that have shifts. */
export function monthlyMix(shifts: ShiftEntry[], count = 6) {
  const months = [...new Set(shifts.map((s) => s.date.slice(0, 7)))].sort().slice(-count);
  return months.map((month) => {
    const list = shifts.filter((s) => s.date.startsWith(month));
    return { month, values: [sum(list, (s) => s.batchPay), sum(list, (s) => s.tips), sum(list, (s) => s.boosts), sum(list, (s) => s.adjustments)] };
  });
}

export const START_BUCKETS = ['Before noon', 'Noon to 5pm', '5pm onward'];

/** Average gross per active hour for each weekday and start window. */
export function heatmap(shifts: ShiftEntry[]) {
  return WEEKDAYS.map((day, i) => ({
    day,
    cells: START_BUCKETS.map((_, b) => {
      const list = shifts.filter((s) => {
        if (!s.startTime || weekdayIndex(s.date) !== i || shiftHours(s) <= 0) return false;
        const h = Number(s.startTime.slice(0, 2));
        return b === (h >= 4 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : 2);
      });
      return { count: list.length, hourly: ratio(sum(list, shiftGross), sum(list, shiftHours)) };
    }),
  }));
}

/** Marked days by weekday. A day that also has a shift is not counted. */
export function offDayStats(data: AppData) {
  const worked = new Set(data.shifts.map((s) => s.date));
  const off = data.offdays.filter((o) => !worked.has(o.date));
  const rows = WEEKDAYS.map((day, i) => {
    const list = off.filter((o) => weekdayIndex(o.date) === i);
    const none = list.filter((o) => o.reason === 'none').length;
    const workedDays = new Set(data.shifts.filter((s) => weekdayIndex(s.date) === i).map((s) => s.date)).size;
    return { day, none, notWorth: list.length - none, worked: workedDays };
  });
  return { rows, none: off.filter((o) => o.reason === 'none').length, notWorth: off.filter((o) => o.reason === 'not-worth').length, worked: worked.size };
}
