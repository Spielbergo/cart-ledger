import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ScanLine } from 'lucide-react';
import { CATEGORIES, STORES, type AnyEntry, type EntryKind, type ExpenseCategory, type ExpenseEntry, type MileageEntry, type ShiftEntry, type Store } from '../types';
import { shiftGross, shiftHours } from '../utils/analytics';
import { money, num, pct, round2, todayISO } from '../utils/format';
import { parseReceiptText, parseShiftText, recognize } from '../utils/ocr';
import { newId } from '../utils/storage';
import BulkImport from './BulkImport';
import Modal from './Modal';
import s from './EntryModal.module.css';

export interface EntryRequest {
  kind: EntryKind;
  date?: string;
  entry?: AnyEntry;
}

interface Props {
  request: EntryRequest;
  hstRate: number;
  lastOdometer: number | null;
  vehicleCostPerKm: (date: string) => number;
  onSave: (kind: EntryKind, entry: AnyEntry) => void;
  shifts: ShiftEntry[];
  onSaveShifts: (entries: ShiftEntry[]) => void;
  onClose: () => void;
}

type Form = Record<string, string>;
const n = (v: string | undefined): number => (v && Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v: number | string | undefined | null): string => (v === undefined || v === null ? '' : String(v));

function initialForm({ kind, date, entry }: EntryRequest, hstRate: number, lastOdometer: number | null): Form {
  if (entry) {
    const form: Form = {};
    Object.entries(entry).forEach(([k, v]) => (form[k] = text(v as string | number)));
    return form;
  }
  const base: Form = { date: date ?? todayISO() };
  if (kind === 'shift') return { ...base, startTime: '', endTime: '', store: STORES[0], batchCount: '', itemCount: '', batchPay: '', tips: '', boosts: '', adjustments: '', activeHoursOverride: '' };
  if (kind === 'mileage') return { ...base, odometerStart: text(lastOdometer), odometerEnd: '', destination: 'Bridgewater stores and customer addresses', purpose: 'Instacart deliveries' };
  return { ...base, category: CATEGORIES[0], vendor: '', total: '', hstRate: text(hstRate), litres: '', pricePerLitre: '', odometer: '', fullTank: 'true' };
}

export default function EntryModal({ request, hstRate, lastOdometer, vehicleCostPerKm, onSave, shifts, onSaveShifts, onClose }: Props) {
  const [kind, setKind] = useState<EntryKind>(request.kind);
  const [form, setForm] = useState<Form>(() => initialForm(request, hstRate, lastOdometer));
  const [error, setError] = useState('');
  const [scanState, setScanState] = useState('');
  const [rawText, setRawText] = useState('');
  const scanning = useRef(false);
  const generation = useRef(0);
  const editing = Boolean(request.entry);
  const [bulk, setBulk] = useState<File[] | null>(null);

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const switchKind = (next: EntryKind) => {
    generation.current++;
    setKind(next);
    setForm(initialForm({ kind: next, date: form.date }, hstRate, lastOdometer));
    setError('');
    setScanState('');
    setRawText('');
  };

  const scan = useCallback(async (image: Blob) => {
    if (kind === 'mileage' || scanning.current) return;
    scanning.current = true;
    const mine = generation.current;
    setScanState('Starting OCR...');
    try {
      const output = await recognize(image, (p) => setScanState(`Reading image ${Math.round(p * 100)}%`));
      if (mine !== generation.current) return;
      setRawText(output);
      const found: Form = {};
      if (kind === 'shift') {
        const r = parseShiftText(output, todayISO());
        const map = { date: r.date, startTime: r.startTime, endTime: r.endTime, store: r.store, batchPay: r.batchPay, tips: r.tips, boosts: r.boosts, adjustments: r.adjustments, batchCount: r.batchCount, itemCount: r.itemCount, activeHoursOverride: r.activeHours };
        Object.entries(map).forEach(([k, v]) => v !== undefined && (found[k] = String(v)));
      } else {
        const r = parseReceiptText(output, todayISO());
        const map = { date: r.date, total: r.total, litres: r.litres, pricePerLitre: r.pricePerLitre, vendor: r.vendor };
        Object.entries(map).forEach(([k, v]) => v !== undefined && (found[k] = String(v)));
        if (r.litres) found.category = 'Fuel / Gas';
      }
      setForm((f) => ({ ...f, ...found }));
      const count = Object.keys(found).length;
      setScanState(count ? `Filled ${count} field${count > 1 ? 's' : ''}. Check every value before saving.` : 'No values recognised. Enter them by hand.');
    } catch {
      if (mine === generation.current) setScanState('OCR could not run. Check your connection for the first download, or enter values by hand.');
    } finally {
      scanning.current = false;
    }
  }, [kind]);

  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'))?.getAsFile();
      if (file) {
        e.preventDefault();
        void scan(file);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [scan]);

  const category = form.category as ExpenseCategory;
  const fuel = category === 'Fuel / Gas';
  const total = n(form.total);
  const rate = n(form.hstRate);
  const hst = round2((total * rate) / (100 + rate));
  const shiftDraft = {
    startTime: form.startTime ?? '', endTime: form.endTime ?? '', activeHoursOverride: n(form.activeHoursOverride) || undefined,
    batchPay: n(form.batchPay), tips: n(form.tips), boosts: n(form.boosts), adjustments: n(form.adjustments),
  };
  const gross = shiftGross(shiftDraft);
  const hours = shiftHours(shiftDraft);
  const km = n(form.odometerEnd) - n(form.odometerStart);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = request.entry?.id ?? newId();
    if (!form.date) return setError('Pick a date.');
    if (kind === 'shift') {
      if (hours <= 0) return setError('Enter start and end times, or active hours.');
      const entry: ShiftEntry = {
        id, date: form.date, ...shiftDraft, store: form.store as Store,
        batchCount: n(form.batchCount), itemCount: n(form.itemCount),
      };
      onSave(kind, entry);
    } else if (kind === 'mileage') {
      if (form.odometerStart === '' || km <= 0) return setError('Odometer end must be greater than odometer start.');
      if (!form.destination.trim() || !form.purpose.trim()) return setError('A logbook entry needs a destination and a purpose.');
      const entry: MileageEntry = { id, date: form.date, odometerStart: n(form.odometerStart), odometerEnd: n(form.odometerEnd), destination: form.destination.trim(), purpose: form.purpose.trim() };
      onSave(kind, entry);
    } else {
      if (total <= 0) return setError('Enter the total amount paid.');
      const entry: ExpenseEntry = {
        id, date: form.date, category, vendor: form.vendor.trim(), subtotal: round2(total - hst), hstRate: rate, hst, total: round2(total),
        ...(fuel && {
          litres: n(form.litres) || undefined,
          pricePerLitre: n(form.pricePerLitre) || (n(form.litres) ? Math.round((total / n(form.litres)) * 1000) / 1000 : undefined),
          odometer: n(form.odometer) || undefined,
          fullTank: form.fullTank === 'true',
        }),
      };
      onSave(kind, entry);
    }
  };

  const field = (key: string, label: string, type = 'number', extra: Record<string, string> = {}) => (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={form[key] ?? ''}
        onChange={(e) => set(key, e.target.value)}
        {...(type === 'number' ? { inputMode: 'decimal' as const, step: 'any', min: '0' } : {})}
        {...extra}
      />
    </label>
  );

  const pickFiles = (files: File[]) => {
    if (kind === 'shift' && !editing && files.length > 1) setBulk(files);
    else if (files[0]) void scan(files[0]);
  };

  if (bulk) {
    return (
      <Modal title={`Import ${bulk.length} screenshots`} onClose={onClose}>
        <BulkImport files={bulk} existing={shifts} onSave={onSaveShifts} onCancel={() => setBulk(null)} />
      </Modal>
    );
  }

  return (
    <Modal title={editing ? 'Edit entry' : 'New entry'} onClose={onClose}>
      {!editing && (
        <div className="segmented" role="group" aria-label="Entry type">
          {(['shift', 'mileage', 'expense'] as const).map((k) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => switchKind(k)}>
              {k === 'shift' ? 'Shift' : k === 'mileage' ? 'Mileage' : 'Expense'}
            </button>
          ))}
        </div>
      )}

      {kind !== 'mileage' && (
        <div className={s.scan}>
          <label className="btn">
            <ScanLine size={16} /> {kind === 'shift' ? editing ? 'Scan earnings screenshot' : 'Scan screenshots' : 'Scan receipt photo'}
            <input type="file" accept="image/*" multiple={kind === 'shift' && !editing} hidden onChange={(e) => { pickFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          </label>
          <span className="muted">{kind === 'shift' && !editing ? 'Choose one or several, or paste an image' : 'or paste an image'}</span>
          {scanState && <p role="status">{scanState}</p>}
          {rawText && <details><summary>Text that was read</summary><pre>{rawText}</pre></details>}
        </div>
      )}

      <form onSubmit={submit} noValidate>
        <div className="grid2">
          {field('date', 'Date', 'date')}

          {kind === 'shift' && (
            <>
              <label className="field">
                <span>Store / Zone</span>
                <select value={form.store} onChange={(e) => set('store', e.target.value)}>
                  {STORES.map((x) => <option key={x}>{x}</option>)}
                </select>
              </label>
              {field('startTime', 'Start time', 'time')}
              {field('endTime', 'End time', 'time')}
              {field('activeHoursOverride', 'Active hours (optional)', 'number', { placeholder: 'From clock times' })}
              {field('batchCount', 'Batches')}
              {field('itemCount', 'Items / units')}
              {field('batchPay', 'Batch pay ($)')}
              {field('tips', 'Customer tips ($)')}
              {field('boosts', 'Promotions / peak boosts ($)')}
              {field('adjustments', 'Cash adjustments ($)', 'number', { min: '-100000' })}
            </>
          )}

          {kind === 'mileage' && (
            <>
              {field('odometerStart', 'Odometer start (km)')}
              {field('odometerEnd', 'Odometer end (km)')}
              {field('destination', 'Destination / route', 'text')}
              {field('purpose', 'Business purpose', 'text')}
            </>
          )}

          {kind === 'expense' && (
            <>
              <label className="field">
                <span>Category</span>
                <select value={category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {CATEGORIES.map((x) => <option key={x}>{x}</option>)}
                </select>
              </label>
              {field('vendor', 'Vendor / station', 'text', { list: 'vendors' })}
              <datalist id="vendors">{['Irving', 'Petro-Canada', 'Esso', 'Shell'].map((v) => <option key={v} value={v} />)}</datalist>
              {field('total', 'Total paid, tax included ($)')}
              <label className="field">
                <span>HST rate</span>
                <select value={form.hstRate} onChange={(e) => set('hstRate', e.target.value)}>
                  {[...new Set(['14', '15', '0', form.hstRate])].map((r) => <option key={r} value={r}>{r === '0' ? 'No HST' : `${r}%`}</option>)}
                </select>
              </label>
              {fuel && (
                <>
                  {field('litres', 'Litres purchased')}
                  {field('pricePerLitre', 'Price per litre ($/L)', 'number', { placeholder: total && n(form.litres) ? (total / n(form.litres)).toFixed(3) : '' })}
                  {field('odometer', 'Odometer at pump (km)')}
                  <label className={s.check}>
                    <input type="checkbox" checked={form.fullTank === 'true'} onChange={(e) => set('fullTank', String(e.target.checked))} /> Filled the tank
                  </label>
                </>
              )}
            </>
          )}
        </div>

        <p className={`${s.preview} num`} aria-live="polite">
          {kind === 'shift' && <>Gross {money(gross)} · {num(hours, 2)} h · {hours > 0 ? `${money(gross / hours)}/h gross` : 'add hours'} · Tip to batch {pct(shiftDraft.batchPay > 0 ? shiftDraft.tips / shiftDraft.batchPay : null)}</>}
          {kind === 'mileage' && <>Business distance {km > 0 ? num(km) : '0.0'} km · est. vehicle cost {money(Math.max(0, km) * vehicleCostPerKm(form.date))}</>}
          {kind === 'expense' && <>Subtotal {money(total - hst)} · HST {money(hst)} · Total {money(total)}</>}
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn primary wide">Save {kind === 'shift' ? 'shift' : kind === 'mileage' ? 'trip' : 'expense'}</button>
      </form>
    </Modal>
  );
}
