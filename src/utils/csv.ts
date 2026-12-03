import type { AppData } from '../types';
import { shiftGross, shiftHours, tripKm, yearContext } from './analytics';

type Cell = string | number;

function cell(v: Cell): string {
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  // Stop spreadsheet apps from running text that looks like a formula.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const toCsv = (rows: Cell[][]): string => rows.map((r) => r.map(cell).join(',')).join('\r\n');

const byDate = <T extends { date: string }>(list: T[], year: string) =>
  list.filter((x) => x.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date));

export function shiftsCsv(data: AppData, year: string): string {
  return toCsv([
    ['Date', 'Start', 'End', 'Active Hours', 'Store', 'Batches', 'Items', 'Batch Pay CAD', 'Tips CAD', 'Boosts CAD', 'Adjustments CAD', 'Gross CAD'],
    ...byDate(data.shifts, year).map((s) => [s.date, s.startTime, s.endTime, shiftHours(s), s.store, s.batchCount, s.itemCount, s.batchPay, s.tips, s.boosts, s.adjustments, shiftGross(s)]),
  ]);
}

export function mileageCsv(data: AppData, year: string): string {
  const ctx = yearContext(data, year);
  const odo = data.settings.odometers[year];
  return toCsv([
    ['Date', 'Destination', 'Business Purpose', 'Odometer Start km', 'Odometer End km', 'Business km'],
    ...byDate(data.mileage, year).map((m) => [m.date, m.destination, m.purpose, m.odometerStart, m.odometerEnd, tripKm(m)]),
    [],
    ['Odometer at start of year', odo?.start ?? 'not entered'],
    ['Total km driven', ctx.totalKm ?? 'not available'],
    ['Business km', ctx.businessKm],
    ['Business use %', ctx.businessPct === null ? 'not available' : ctx.businessPct * 100],
  ]);
}

export function expensesCsv(data: AppData, year: string): string {
  return toCsv([
    ['Date', 'Category', 'Vendor', 'Subtotal CAD', 'HST Rate %', 'HST CAD', 'Total CAD', 'Litres', 'Price per Litre', 'Odometer km'],
    ...byDate(data.expenses, year)
      .sort((a, b) => a.category.localeCompare(b.category) || a.date.localeCompare(b.date))
      .map((e) => [e.date, e.category, e.vendor, e.subtotal, e.hstRate, e.hst, e.total, e.litres ?? '', e.pricePerLitre ?? '', e.odometer ?? '']),
  ]);
}

export async function download(filename: string, content: string, type: string): Promise<void> {
  // Installed phone apps often ignore download links, so offer the share sheet there.
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  const file = new File([content], filename, { type });
  if (installed && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadCsv = (filename: string, csv: string): Promise<void> => download(filename, `﻿${csv}`, 'text/csv;charset=utf-8');
