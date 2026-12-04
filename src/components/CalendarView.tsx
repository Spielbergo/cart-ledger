import { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { AppData, DayWeather, OffReason } from '../types';
import type { DaySummary } from '../utils/analytics';
import { dateLabel, daysInMonth, money, num, todayISO, weekdayIndex } from '../utils/format';
import { condition } from '../utils/weather';
import WeatherIcon from './WeatherIcon';
import EntryList, { type EntryActions } from './EntryList';
import Modal from './Modal';
import s from './CalendarView.module.css';

interface Props extends EntryActions {
  data: AppData;
  days: Map<string, DaySummary>;
  weather: Record<string, DayWeather>;
  month: string; // YYYY-MM
  onMonth: (m: string) => void;
  onAdd: (date: string) => void;
  onMark: (date: string, reason: OffReason | null) => void;
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** Tapping the active choice again clears it. */
function MarkButtons({ current, onMark }: { current?: OffReason; onMark: (reason: OffReason | null) => void }) {
  return (
    <span className="toolbar">
      {([['none', 'No offers'], ['not-worth', 'Not worth it']] as const).map(([reason, label]) => (
        <button key={reason} type="button" className={`btn small ${current === reason ? 'primary' : ''}`} aria-pressed={current === reason} onClick={() => onMark(current === reason ? null : reason)}>
          {label}
        </button>
      ))}
    </span>
  );
}

export default function CalendarView({ data, days, weather, month, onMonth, onAdd, onMark, onEdit, onDelete }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [year, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const dates = Array.from({ length: daysInMonth(year, m - 1) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const inMonth = dates.map((d) => days.get(d)).filter((d): d is DaySummary => Boolean(d));
  const best = Math.max(0, ...inMonth.map((d) => d.net));
  const level = (net: number) => (best <= 0 || net <= 0 ? 0 : Math.min(4, Math.ceil((net / best) * 4)));
  const today = todayISO();
  const off = new Map(data.offdays.map((o) => [o.date, o.reason]));
  const worked = new Set(data.shifts.map((x) => x.date));
  const offLabel = (date: string) => (worked.has(date) ? undefined : off.get(date));
  const sel = selected ? days.get(selected) : undefined;
  const w = selected ? weather[selected] : undefined;

  return (
    <section>
      <div className="toolbar">
        <button className="btn small" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
        <h2>{dateLabel(first, { month: 'long', year: 'numeric' })}</h2>
        <button className="btn small" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month"><ChevronRight size={16} /></button>
        <button className="btn small" onClick={() => onMonth(today.slice(0, 7))}>Today</button>
        <span className="num total">
          Net {money(inMonth.reduce((a, d) => a + d.net, 0))} · {num(inMonth.reduce((a, d) => a + d.km, 0))} km
        </span>
      </div>

      {!worked.has(today) && month === today.slice(0, 7) && (
        <div className="toolbar">
          <span>Today:</span>
          <MarkButtons current={off.get(today)} onMark={(r) => onMark(today, r)} />
        </div>
      )}

      <div className={s.grid}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className={s.head}>{d}</div>)}
        {Array.from({ length: weekdayIndex(first) }, (_, i) => <div key={`pad${i}`} className={s.pad} />)}
        {dates.map((date) => {
          const day = days.get(date);
          const wx = weather[date];
          const hasMoney = day && (day.gross !== 0 || day.net !== 0);
          const mark = offLabel(date);
          return (
            <button
              key={date}
              className={`${s.cell} ${s[`level${level(day?.net ?? 0)}`]} ${date === today ? s.today : ''}`}
              onClick={() => setSelected(date)}
              aria-label={`${dateLabel(date)}, ${hasMoney ? `net ${money(day.net)}` : 'no earnings'}${mark ? (mark === 'none' ? ', no offers' : ', offers not worth it') : ''}`}
            >
              <span className={s.top}>
                <b className="num">{Number(date.slice(8))}</b>
                {wx && <span className={`${s.wx} num`}><WeatherIcon code={wx.code} size={13} />{num(wx.high, 0)}°</span>}
              </span>
              {hasMoney && <span className={`${s.net} num`}>${num(day.net, 0)}</span>}
              {mark && <span className={s.off}>{mark === 'none' ? 'None' : 'Skipped'}</span>}
              {day && (day.batches > 0 || day.km > 0) && (
                <span className={`${s.badge} num`}><span>{day.batches}b</span> <span>{num(day.km, 0)}km</span></span>
              )}
            </button>
          );
        })}
      </div>
      <p className="muted">Stronger green means higher net profit relative to your best day this month. None: no offers. Skipped: offers were not worth it.</p>

      {selected && (
        <Modal drawer title={dateLabel(selected, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} onClose={() => setSelected(null)}>
          <div className="stats">
            <div><small>Gross</small><strong className="num">{money(sel?.gross ?? 0)}</strong></div>
            <div><small>Est. costs</small><strong className="num">{money(sel?.cost ?? 0)}</strong></div>
            <div><small>Net</small><strong className="num">{money(sel?.net ?? 0)}</strong></div>
            <div><small>Distance</small><strong className="num">{num(sel?.km ?? 0)} km</strong></div>
          </div>
          {!worked.has(selected) && selected <= today && (
            <>
              <h3>No deliveries?</h3>
              <MarkButtons current={off.get(selected)} onMark={(r) => onMark(selected, r)} />
            </>
          )}
          <h3>Weather</h3>
          {w ? (
            <p className="num">
              <WeatherIcon code={w.code} /> {condition(w.code).label}. High {num(w.high)}°C, low {num(w.low)}°C, precipitation {num(w.precipitation)} mm, snow {num(w.snowfall)} cm.
              {w.source === 'demo' && ' (Invented demo weather.)'}
              {w.source === 'recent' && ' (Provisional, will update from the archive.)'}
            </p>
          ) : (
            <p className="muted">{selected > today ? 'Actual weather is recorded once the day arrives.' : 'Weather not loaded yet.'}</p>
          )}
          <h3>Entries</h3>
          <EntryList
            shifts={data.shifts.filter((x) => x.date === selected)}
            mileage={data.mileage.filter((x) => x.date === selected)}
            expenses={data.expenses.filter((x) => x.date === selected)}
            days={days}
            onEdit={(k, e) => { setSelected(null); onEdit(k, e); }}
            onDelete={onDelete}
          />
          <button className="btn primary wide" onClick={() => { const d = selected; setSelected(null); onAdd(d); }}>
            <Plus size={16} /> Add Entry for This Date
          </button>
        </Modal>
      )}
    </section>
  );
}
