import type { Store } from '../types';

export interface ShiftScan {
  date?: string;
  startTime?: string;
  endTime?: string;
  store?: Store;
  batchPay?: number;
  tips?: number;
  boosts?: number;
  adjustments?: number;
  batchCount?: number;
  itemCount?: number;
  activeHours?: number;
}

export interface ReceiptScan {
  date?: string;
  total?: number;
  litres?: number;
  pricePerLitre?: number;
  vendor?: string;
}

/**
 * Reads images one after another with a single engine. A failed image gives null and the rest continue.
 * Images stay in the browser. Tesseract downloads its engine and English data from a CDN on first use.
 */
export async function recognizeAll(images: Blob[], onProgress: (index: number, p: number) => void): Promise<(string | null)[]> {
  const { createWorker } = await import('tesseract.js');
  let current = 0;
  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(current, m.progress);
    },
  });
  try {
    const texts: (string | null)[] = [];
    for (const image of images) {
      onProgress(current, 0);
      try {
        texts.push((await worker.recognize(image)).data.text);
      } catch {
        texts.push(null);
      }
      current++;
    }
    return texts;
  } finally {
    await worker.terminate();
  }
}

export async function recognize(image: Blob, onProgress: (p: number) => void): Promise<string> {
  const [text] = await recognizeAll([image], (_, p) => onProgress(p));
  if (text === null) throw new Error('The image could not be read.');
  return text;
}

const MONEY = /([-−–]\s*)?\$\s*([-−–]\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s?[.,]\s?(\d{2})(?!\d)/g;

function amounts(line: string): number[] {
  return [...line.matchAll(MONEY)].map((m) => (m[1] || m[2] ? -1 : 1) * Number(`${m[3].replace(/,/g, '')}.${m[4]}`));
}

/** Amounts on lines with this label, or on the line right after a label that stands alone. */
function labelledAll(lines: string[], label: RegExp): number[] {
  return lines.flatMap((line, i) => {
    if (!label.test(line)) return [];
    let values = amounts(line);
    if (!values.length && lines[i + 1] && /^[\s+\-−–]*\$/.test(lines[i + 1])) values = amounts(lines[i + 1]);
    return values.slice(-1);
  });
}

/**
 * Instacart repeats a figure as a heading and again as a detail line, so the first label that matches wins
 * and its repeats are not added together. Labels are listed from most to least reliable.
 */
function firstLabelled(lines: string[], ...labels: RegExp[]): number | undefined {
  for (const label of labels) {
    const found = labelledAll(lines, label);
    if (found.length) return found[0];
  }
  return undefined;
}

const total = (values: number[]): number | undefined => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100 : undefined);

/** "1:15pm" to "13:15", taken from the last line that carries the label. */
function clockTime(lines: string[], label: RegExp): string | undefined {
  const matches = lines.flatMap((l) => (label.test(l) ? [l.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s?m/i)] : [])).filter(Boolean);
  const m = matches[matches.length - 1];
  if (!m) return undefined;
  const hour = (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${m[2]}`;
}

/** Reads only the "Active hours" line, so notices such as "2 hours to decrease tips" are ignored. */
function activeTime(lines: string[]): number | undefined {
  const i = lines.findIndex((l) => /active\s*(time|hours?)/i.test(l));
  if (i < 0) return undefined;
  let value = lines[i].replace(/^.*?active\s*(time|hours?)\s*:?/i, '').trim();
  if (!value) value = lines[i + 1] ?? '';
  const part = (unit: string) => Number(value.match(new RegExp(`(\\d+)\\s*(?:${unit})(?![a-z])`, 'i'))?.[1] ?? 0);
  const hours = part('h|hrs?|hours?') + part('m|mins?|minutes?') / 60 + part('s|secs?|seconds?') / 3600;
  const result = hours || Number(value.match(/^\d+(\.\d+)?/)?.[0] ?? 0);
  return result ? Math.round(result * 100) / 100 : undefined;
}

const STORE_NAMES: [RegExp, Store][] = [
  [/superstore/i, 'Superstore Bridgewater'],
  [/wal-?mart/i, 'Walmart Bridgewater'],
  [/sobeys/i, 'Sobeys'],
  [/pharmasave/i, 'Pharmasave'],
];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y: number, m: number, d: number): string | undefined {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : undefined;
}

export function parseDate(text: string, today: string): string | undefined {
  let m = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?!\d)(?:,?\s*(20\d{2}))?/i);
  if (m) {
    const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    let result = iso(m[3] ? +m[3] : +today.slice(0, 4), month, +m[2]);
    if (!m[3] && result && result > today) result = iso(+today.slice(0, 4) - 1, month, +m[2]);
    return result;
  }
  // Numeric dates are ambiguous. Prefer month/day unless that is impossible or lands in the future.
  m = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2}|\d{2})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const md = iso(y, +m[1], +m[2]);
    const dm = iso(y, +m[2], +m[1]);
    return md && md <= today ? md : (dm ?? md);
  }
  return undefined;
}

export function parseShiftText(text: string, today: string): ShiftScan {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const scan: ShiftScan = {
    date: parseDate(text, today),
    batchPay: firstLabelled(lines, /batch\s*pay/i, /batch\s*earnings|instacart\s*(pay|earnings)/i),
    // A tips summary line wins. Without one, the per-order tips are added up.
    tips: firstLabelled(lines, /^(customer\s+|total\s+)?tips?\b/i) ?? total(labelledAll(lines, /\btips?\b/i)),
    boosts: total(labelledAll(lines, /peak\s*(pay|boost)|boosts?\b|promo(tion)?s?\b|incentive|bonus/i)),
    adjustments: total(labelledAll(lines, /adjustment/i)),
    activeHours: activeTime(lines),
    // The header, e.g. "Monday, November 30, 1:15pm", is the fallback start time.
    startTime: clockTime(lines, /accepted/i) ?? clockTime(lines, /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,/i),
    endTime: clockTime(lines, /drop[\s-]*off|delivered/i),
    store: STORE_NAMES.find(([pattern]) => pattern.test(text))?.[1],
  };
  const batches =
    text.match(/(\d+)\s*batch(?:es)?\b(?!\s*(pay|earn))/i) ??
    text.match(/\bbatches\b\s*[:\-]?\s*(\d+)/i) ??
    text.match(/^\s*(\d+)\s+(?:shop\s*(?:and|&)\s*deliver|delivery\s*only|full\s*service|shop\s*only)/im);
  if (batches) scan.batchCount = Number(batches[1]);
  // The same order line appears at pickup and drop off, so take the largest rather than the sum.
  const items = [...text.matchAll(/(\d+)\s*items\b/gi)].map((m) => Number(m[1]));
  const itemLabel = text.match(/\b(?:items|units)\b\s*[:\-]\s*(\d+)/i) ?? text.match(/(\d+)\s*units\b/i);
  if (items.length) scan.itemCount = Math.max(...items);
  else if (itemLabel) scan.itemCount = Number(itemLabel[1]);
  // With no labelled breakdown, offer a lone total as batch pay for the user to split.
  if (scan.batchPay === undefined && scan.tips === undefined) scan.batchPay = firstLabelled(lines, /total|earnings/i);
  return scan;
}

const VENDORS = ['Irving', 'Petro-Canada', 'Esso', 'Shell', 'Ultramar', 'Wilsons', 'Canadian Tire', 'Needs'];

export function parseReceiptText(text: string, today: string): ReceiptScan {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const scan: ReceiptScan = { date: parseDate(text, today) };
  const decimals = (l: string) => [...l.matchAll(/(\d+)[.,](\d{2})(?!\d)/g)].map((m) => Number(`${m[1]}.${m[2]}`));
  const totalLines = lines.filter((l) => /\btotal\b|\bamount\b/i.test(l) && !/sub\s*-?\s*total|total\s*(hst|tax|savings|litres)/i.test(l));
  const totals = totalLines.flatMap(decimals);
  if (totals.length) scan.total = Math.max(...totals);
  else {
    const all = lines.flatMap(amounts);
    if (all.length) scan.total = Math.max(...all);
  }
  const litres =
    text.match(/(\d{1,3}[.,]\d{1,3})\s*(?:L\b|litres?|liters?)(?!\s*\/)/i) ??
    text.match(/(?:litres?|liters?|volume)\s*[:\-]?\s*(\d{1,3}[.,]\d{1,3})/i);
  if (litres) scan.litres = Number(litres[1].replace(',', '.'));
  // Pumps show either $1.559/L or 155.9 cents/L.
  const price =
    text.match(/\$?\s*(\d{1,3}[.,]\d{1,3})\s*(?:¢|c)?\s*\/\s*L/i) ?? text.match(/(?:price|\$\/L)\s*(?:\/\s*L)?\s*[:\-]?\s*\$?\s*(\d{1,3}[.,]\d{1,3})/i);
  if (price) {
    const p = Number(price[1].replace(',', '.'));
    scan.pricePerLitre = p > 20 ? Math.round(p * 10) / 1000 : p;
  }
  const flat = text.toLowerCase().replace(/[^a-z]/g, '');
  scan.vendor = VENDORS.find((v) => flat.includes(v.toLowerCase().replace(/[^a-z]/g, '')));
  return scan;
}
