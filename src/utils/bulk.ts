import { STORES, type ShiftEntry, type Store } from '../types';
import { shiftHours } from './analytics';
import { parseShiftText } from './ocr';
import { newId } from './storage';

export interface Draft {
  key: string;
  file: string;
  include: boolean;
  storeFound: boolean;
  readFailed: boolean;
  form: Record<'date' | 'store' | 'startTime' | 'endTime' | 'activeHours' | 'batchPay' | 'tips' | 'boosts' | 'adjustments' | 'batchCount' | 'itemCount', string>;
}

export function toDraft(file: string, text: string | null, today: string): Draft {
  const r = text === null ? {} : parseShiftText(text, today);
  const s = (v: number | string | undefined) => (v === undefined ? '' : String(v));
  return {
    key: newId(),
    file,
    include: true,
    storeFound: Boolean('store' in r && r.store),
    readFailed: text === null,
    form: {
      date: s(r.date), store: r.store ?? STORES[0], startTime: s(r.startTime), endTime: s(r.endTime), activeHours: s(r.activeHours),
      batchPay: s(r.batchPay), tips: s(r.tips), boosts: s(r.boosts), adjustments: s(r.adjustments),
      batchCount: s(r.batchCount), itemCount: s(r.itemCount),
    },
  };
}

export function toShift(d: Draft): ShiftEntry {
  const f = d.form;
  const n = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    id: d.key, date: f.date, store: f.store as Store, startTime: f.startTime, endTime: f.endTime,
    activeHoursOverride: n(f.activeHours) || undefined,
    batchPay: n(f.batchPay), tips: n(f.tips), boosts: n(f.boosts), adjustments: n(f.adjustments),
    batchCount: n(f.batchCount), itemCount: n(f.itemCount),
  };
}

export function problem(d: Draft): string | null {
  const s = toShift(d);
  if (!s.date) return 'Add a date.';
  if (shiftHours(s) <= 0) return 'Add active hours, or start and end times.';
  if (s.batchPay + s.tips + s.boosts + s.adjustments === 0) return 'Add the earnings.';
  return null;
}

/** Same date, start time, pay and tips almost certainly means the same screenshot twice. */
const fingerprint = (s: ShiftEntry) => [s.date, s.startTime, s.batchPay.toFixed(2), s.tips.toFixed(2)].join('|');

export function isDuplicate(d: Draft, earlier: Draft[], existing: ShiftEntry[]): boolean {
  if (problem(d)) return false;
  const mine = fingerprint(toShift(d));
  return existing.some((s) => fingerprint(s) === mine) || earlier.some((o) => !problem(o) && fingerprint(toShift(o)) === mine);
}
