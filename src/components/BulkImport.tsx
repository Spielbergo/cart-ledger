import { useEffect, useRef, useState } from 'react';
import { STORES, type ShiftEntry } from '../types';
import { isDuplicate, problem, toDraft, toShift, type Draft } from '../utils/bulk';
import { money, todayISO } from '../utils/format';
import { shiftGross } from '../utils/analytics';
import { recognizeAll } from '../utils/ocr';
import s from './EntryModal.module.css';

interface Props {
  files: File[];
  existing: ShiftEntry[];
  onSave: (entries: ShiftEntry[]) => void;
  onCancel: () => void;
}

const FIELDS: [keyof Draft['form'], string, string][] = [
  ['date', 'Date', 'date'], ['startTime', 'Start', 'time'], ['endTime', 'End', 'time'], ['activeHours', 'Active hours', 'number'],
  ['batchPay', 'Batch pay ($)', 'number'], ['tips', 'Tips ($)', 'number'], ['boosts', 'Boosts ($)', 'number'], ['adjustments', 'Adjustments ($)', 'number'],
  ['batchCount', 'Batches', 'number'], ['itemCount', 'Items', 'number'],
];

export default function BulkImport({ files, existing, onSave, onCancel }: Props) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [progress, setProgress] = useState('Starting OCR...');
  const [failed, setFailed] = useState(false);
  const saved = useRef(existing);

  useEffect(() => {
    let live = true;
    recognizeAll(files, (i, p) => live && setProgress(`Reading ${i + 1} of ${files.length} (${Math.round(p * 100)}%)`))
      .then((texts) => {
        if (!live) return;
        const list = texts.map((t, i) => toDraft(files[i].name, t, todayISO()));
        // Likely repeats start unticked; the person can tick them again.
        setDrafts(list.map((d, i) => ({ ...d, include: !isDuplicate(d, list.slice(0, i), saved.current) })));
      })
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [files]);

  if (failed) return <><p className="error">OCR could not start. Check your connection and try again.</p><button className="btn wide" onClick={onCancel}>Back</button></>;
  if (!drafts) return <><p role="status">{progress}</p><p className="muted">Keep this window open.</p><button className="btn wide" onClick={onCancel}>Cancel</button></>;

  const update = (key: string, patch: Partial<Draft>) => setDrafts((list) => list!.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const chosen = drafts.filter((d) => d.include);
  const blocked = chosen.filter((d) => problem(d));

  return (
    <>
      <p>Check each shift before saving. Each screenshot becomes one shift.</p>
      {drafts.map((d, i) => {
        const issue = problem(d);
        return (
          <details key={d.key} className={s.draft} open={Boolean(issue)}>
            <summary>
              <input type="checkbox" checked={d.include} aria-label={`Include screenshot ${i + 1}`} onClick={(e) => e.stopPropagation()} onChange={(e) => update(d.key, { include: e.target.checked })} />
              <span className="num">
                <strong>{d.form.date || 'No date'} · {money(shiftGross(toShift(d)))}</strong>
                <small className="muted">{d.form.store}{d.form.startTime && ` · ${d.form.startTime}`} · {d.file}</small>
                {issue && <small className="error">{d.readFailed ? 'Image could not be read. ' : ''}{issue}</small>}
                {isDuplicate(d, drafts.slice(0, i), existing) && <small className="error">Looks like a duplicate.</small>}
                {!d.storeFound && !d.readFailed && <small className="muted">Store not detected, check it.</small>}
              </span>
            </summary>
            <div className="grid2">
              <label className="field">
                <span>Store</span>
                <select value={d.form.store} onChange={(e) => update(d.key, { form: { ...d.form, store: e.target.value } })}>
                  {STORES.map((x) => <option key={x}>{x}</option>)}
                </select>
              </label>
              {FIELDS.map(([key, label, type]) => (
                <label className="field" key={key}>
                  <span>{label}</span>
                  <input type={type} step="any" inputMode={type === 'number' ? 'decimal' : undefined} value={d.form[key]} onChange={(e) => update(d.key, { form: { ...d.form, [key]: e.target.value } })} />
                </label>
              ))}
            </div>
          </details>
        );
      })}
      {blocked.length > 0 && <p className="error">Fix or untick {blocked.length} before saving.</p>}
      <button className="btn primary wide" disabled={!chosen.length || blocked.length > 0} onClick={() => onSave(chosen.map(toShift))}>
        Save {chosen.length} shift{chosen.length === 1 ? '' : 's'}
      </button>
      <button className="btn wide" onClick={onCancel}>Discard and go back</button>
    </>
  );
}
