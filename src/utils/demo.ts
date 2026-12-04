import type { AppData, DayWeather, ExpenseCategory, ExpenseEntry, Store } from '../types';
import { addDays, round2, weekdayIndex } from './format';
import { defaultSettings, newId } from './storage';

/** Deterministic sample data for the 90 days ending today. Every figure is invented. */
export function buildDemo(today: string): { data: AppData; weather: Record<string, DayWeather> } {
  let seed = 4437;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const between = (a: number, b: number) => a + rand() * (b - a);
  const data: AppData = { version: 1, shifts: [], mileage: [], expenses: [], offdays: [], settings: { ...defaultSettings, odometers: {} } };
  const weather: Record<string, DayWeather> = {};
  const stores: Store[] = ['Superstore Bridgewater', 'Superstore Bridgewater', 'Walmart Bridgewater', 'Sobeys', 'Pharmasave'];
  const yearStartOdo: Record<string, number> = {};
  let odo = 84200;
  let sinceFill = 0;

  const expense = (date: string, category: ExpenseCategory, vendor: string, total: number, extra: Partial<ExpenseEntry> = {}) => {
    const hst = round2((total * 14) / 114);
    data.expenses.push({ id: newId(), date, category, vendor, subtotal: round2(total - hst), hstRate: 14, hst, total: round2(total), ...extra });
  };

  for (let i = 89; i >= 0; i--) {
    const date = addDays(today, -i);
    const year = date.slice(0, 4);
    yearStartOdo[year] ??= odo;
    const month = Number(date.slice(5, 7));
    const high = round2([-1, -1, 3, 9, 15, 20, 24, 24, 20, 14, 8, 2][month - 1] + between(-5, 5));
    const wet = rand() < 0.34;
    const snow = wet && high <= 1;
    weather[date] = {
      date,
      high,
      low: round2(high - between(4, 9)),
      code: snow ? 73 : wet ? 63 : rand() < 0.5 ? 1 : 3,
      precipitation: wet ? round2(between(2, 22)) : 0,
      snowfall: snow ? round2(between(1, 9)) : 0,
      source: 'demo',
      fetchedOn: today,
    };

    const personal = Math.round(between(4, 22));
    odo += personal;
    sinceFill += personal;
    const weekend = weekdayIndex(date) >= 5;
    if (rand() < (weekend ? 0.85 : 0.55)) {
      const start = [9, 10, 13, 17][Math.floor(rand() * 4)];
      const hours = between(2.5, 5.5);
      const end = Math.round((start + hours) * 60);
      const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const batches = Math.max(1, Math.round(hours * between(0.7, 1.3)));
      const lift = (weekend ? 1.15 : 1) * (wet ? 1.18 : 1);
      data.shifts.push({
        id: newId(),
        date,
        startTime: hhmm(start * 60),
        endTime: hhmm(end),
        store: stores[Math.floor(rand() * stores.length)],
        batchCount: batches,
        itemCount: Math.round(batches * between(14, 34)),
        batchPay: round2(batches * between(9, 15)),
        tips: round2(batches * between(5, 12) * lift),
        boosts: rand() < (wet ? 0.6 : 0.2) ? round2(between(3, 12)) : 0,
        adjustments: rand() < 0.07 ? round2(between(2, 8)) : 0,
      });
      const km = Math.round(batches * between(9, 17));
      data.mileage.push({
        id: newId(),
        date,
        odometerStart: odo,
        odometerEnd: odo + km,
        destination: 'Bridgewater stores and customer addresses',
        purpose: `Instacart deliveries, ${batches} batch${batches > 1 ? 'es' : ''}`,
      });
      odo += km;
      sinceFill += km;
    }
    // Some days without a shift are marked as no-delivery days.
    if (i > 0 && !data.shifts.some((x) => x.date === date) && rand() < 0.5) data.offdays.push({ id: date, date, reason: rand() < 0.5 ? 'none' : 'not-worth' });
    if (sinceFill > 430) {
      const litres = round2((sinceFill * between(8.1, 9.2)) / 100);
      const price = round2(between(1.52, 1.68));
      expense(date, 'Fuel / Gas', ['Irving', 'Petro-Canada', 'Esso', 'Shell'][Math.floor(rand() * 4)], litres * price, {
        litres,
        pricePerLitre: price,
        odometer: odo,
        fullTank: true,
      });
      sinceFill = 0;
    }
    if (date.endsWith('-15')) expense(date, 'Phone & Data Plan', 'Mobile carrier', 74.1);
    if (i === 70) expense(date, 'Insulated Bags & Carts', 'Canadian Tire', 62.69);
    if (i === 41) expense(date, 'Vehicle Maintenance & Tires', 'Tire shop', 148.2);
    if (i === 20 || i === 55) expense(date, 'Car Wash & Detailing', 'Irving', 15.96);
  }
  for (const [year, start] of Object.entries(yearStartOdo)) {
    const end = Math.max(...data.mileage.filter((m) => m.date.startsWith(year)).map((m) => m.odometerEnd), start);
    // The demo has no history before its first day, so that reading stands in for 1 January.
    data.settings.odometers[year] = { start, current: year === today.slice(0, 4) ? odo : end };
  }
  return { data, weather };
}
