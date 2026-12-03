export interface ShiftScan {
  date?: string;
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

/** The image stays in the browser. Tesseract downloads its engine and English data from a CDN on first use. */
export async function recognize(image: Blob, onProgress: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

const MONEY = /([-−–]\s*)?\$\s*([-−–]\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s?[.,]\s?(\d{2})(?!\d)/g;

function amounts(line: string): number[] {
  return [...line.matchAll(MONEY)].map((m) => (m[1] || m[2] ? -1 : 1) * Number(`${m[3].replace(/,/g, '')}.${m[4]}`));
}

/** Amount on the labelled line, or on the line right after a label that stands alone. */
function labelled(lines: string[], label: RegExp): number | undefined {
  let found: number | undefined;
  lines.forEach((line, i) => {
    if (!label.test(line)) return;
    let values = amounts(line);
    if (!values.length && lines[i + 1] && /^[\s+\-−–]*\$/.test(lines[i + 1])) values = amounts(lines[i + 1]);
    if (values.length) found = (found ?? 0) + values[values.length - 1];
  });
  return found;
}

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
    batchPay: labelled(lines, /batch\s*(pay|earnings)|instacart\s*(pay|earnings)/i),
    tips: labelled(lines, /\btips?\b/i),
    boosts: labelled(lines, /peak\s*(pay|boost)|boosts?\b|promo(tion)?s?\b|incentive|bonus/i),
    adjustments: labelled(lines, /adjustment/i),
  };
  const batches = text.match(/(\d+)\s*batch(?:es)?\b(?!\s*(pay|earn))/i) ?? text.match(/\bbatches\b\s*[:\-]?\s*(\d+)/i);
  if (batches) scan.batchCount = Number(batches[1]);
  const items = text.match(/(\d+)\s*(?:items|units)\b/i) ?? text.match(/\b(?:items|units)\b\s*[:\-]?\s*(\d+)/i);
  if (items) scan.itemCount = Number(items[1]);
  const hm = text.match(/(\d{1,2})\s*h(?:rs?|ours?)?\b\s*(?:(\d{1,2})\s*m(?:in(?:ute)?s?)?\b)?/i);
  const activeLine = lines.find((l) => /active\s*(time|hours)/i.test(l));
  const decimal = activeLine?.match(/(\d+\.\d+)/);
  if (decimal) scan.activeHours = Number(decimal[1]);
  else if (hm) scan.activeHours = Math.round((Number(hm[1]) + Number(hm[2] ?? 0) / 60) * 100) / 100;
  else {
    const mins = text.match(/(\d{1,3})\s*min(?:ute)?s?\b/i);
    if (mins) scan.activeHours = Math.round((Number(mins[1]) / 60) * 100) / 100;
  }
  // With no labelled breakdown, offer a lone total as batch pay for the user to split.
  if (scan.batchPay === undefined && scan.tips === undefined) {
    const total = labelled(lines, /total|earnings/i);
    if (total !== undefined) scan.batchPay = total;
  }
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
