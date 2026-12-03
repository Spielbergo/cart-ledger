import { Pencil, Trash2 } from 'lucide-react';
import type { AnyEntry, AppData, EntryKind } from '../types';
import { shiftGross, shiftHours, shiftNet, tripKm, type DaySummary } from '../utils/analytics';
import { dateLabel, money, num, pct } from '../utils/format';

export interface EntryActions {
  onEdit: (kind: EntryKind, entry: AnyEntry) => void;
  onDelete: (kind: EntryKind, id: string) => void;
}

type Subset = Pick<AppData, 'shifts' | 'mileage' | 'expenses'>;

export default function EntryList({ shifts, mileage, expenses, days, onEdit, onDelete }: Subset & EntryActions & { days: Map<string, DaySummary> }) {
  const rows = [
    ...shifts.map((e) => {
      const hours = shiftHours(e);
      const net = shiftNet(e, days);
      return {
        kind: 'shift' as const, entry: e as AnyEntry,
        title: e.store,
        detail: `${e.startTime || '?'} to ${e.endTime || '?'} · ${num(hours, 2)} h · ${e.batchCount} batches · ${e.itemCount} items`,
        extra: `Pay ${money(e.batchPay)} · Tips ${money(e.tips)} · Boosts ${money(e.boosts)} · Adj. ${money(e.adjustments)} · Tip to batch ${pct(e.batchPay > 0 ? e.tips / e.batchPay : null)}${hours > 0 ? ` · ${money(shiftGross(e) / hours)}/h gross, ${money(net / hours)}/h net` : ''}`,
        value: money(shiftGross(e)),
      };
    }),
    ...mileage.map((e) => ({
      kind: 'mileage' as const, entry: e as AnyEntry,
      title: e.purpose,
      detail: `${e.destination} · ${num(e.odometerStart)} to ${num(e.odometerEnd)} km`,
      extra: '',
      value: `${num(tripKm(e))} km`,
    })),
    ...expenses.map((e) => ({
      kind: 'expense' as const, entry: e as AnyEntry,
      title: `${e.category}${e.vendor ? `, ${e.vendor}` : ''}`,
      detail: `Subtotal ${money(e.subtotal)} · HST ${money(e.hst)}${e.litres ? ` · ${num(e.litres, 2)} L at $${num(e.pricePerLitre ?? e.total / e.litres, 3)}/L` : ''}`,
      extra: '',
      value: money(e.total),
    })),
  ].sort((a, b) => b.entry.date.localeCompare(a.entry.date));

  if (!rows.length) return <p className="muted">No entries yet.</p>;

  return (
    <ul className="list">
      {rows.map((r) => (
        <li key={r.entry.id}>
          <div>
            <small className="muted">{dateLabel(r.entry.date)} · {r.kind === 'shift' ? 'Shift' : r.kind === 'mileage' ? 'Trip' : 'Expense'}</small>
            <strong>{r.title}</strong>
            <span className="num">{r.detail}</span>
            {r.extra && <span className="num muted">{r.extra}</span>}
          </div>
          <div className="listSide">
            <strong className="num">{r.value}</strong>
            <span>
              <button className="btn small" aria-label={`Edit ${r.title}`} onClick={() => onEdit(r.kind, r.entry)}><Pencil size={14} /></button>
              <button className="btn small" aria-label={`Delete ${r.title}`} onClick={() => onDelete(r.kind, r.entry.id)}><Trash2 size={14} /></button>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
