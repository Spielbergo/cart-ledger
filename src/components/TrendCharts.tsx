import { useState, type ReactNode } from 'react';
import type { AppData } from '../types';
import { heatmap, monthlyMix, shiftGross, shiftHours, START_BUCKETS, weeklyTrend, type DaySummary } from '../utils/analytics';
import { dateLabel, money, num } from '../utils/format';
import s from './TrendCharts.module.css';

const W = 640;
const H = 220;
const PAD = { left: 62, right: 8, top: 10, bottom: 24 };
const SOURCES = ['Batch pay', 'Tips', 'Boosts', 'Adjustments'];

/** Round axis bounds that always include zero. */
function scale(values: number[]) {
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const raw = (hi - lo) / 4;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((x) => x >= raw) as number;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const y = (v: number) => PAD.top + ((max - v) / (max - min)) * (H - PAD.top - PAD.bottom);
  return { ticks, y };
}

function Grid({ ticks, y }: ReturnType<typeof scale>) {
  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          <line className={s.grid} x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
          <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end">${num(t, 0)}</text>
        </g>
      ))}
    </>
  );
}

/** Chart card with a tap or hover readout (phones have no hover) and a table of the same values. */
function Card({ title, readout, head, rows, children }: { title: string; readout: string; head: string[]; rows: string[][]; children: ReactNode }) {
  return (
    <figure className={s.card}>
      <figcaption>{title}</figcaption>
      <p className={`${s.readout} num`} aria-live="polite">{readout || 'Tap or hover the chart for values.'}</p>
      {children}
      <details>
        <summary>Show table</summary>
        <div className="tableWrap">
          <table>
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const pick = (set: (v: string) => void, value: string) => ({ onPointerEnter: () => set(value), onClick: () => set(value) });
const week = (iso: string) => dateLabel(iso, { month: 'short', day: 'numeric' });

export default function TrendCharts({ data, days, today }: { data: AppData; days: Map<string, DaySummary>; today: string }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [c, setC] = useState('');
  const [d, setD] = useState('');
  const [e, setE] = useState('');

  if (!data.shifts.length) return null;

  const weeks = weeklyTrend(days, today);
  const slot = (W - PAD.left - PAD.right) / weeks.length;
  const x = (i: number) => PAD.left + slot * i + slot / 2;
  const net = scale(weeks.map((w) => w.net));
  const hourly = scale(weeks.map((w) => w.netHourly ?? 0));

  const mix = monthlyMix(data.shifts);
  const mixMax = Math.max(1, ...mix.map((m) => m.values.reduce((t, v) => t + Math.max(0, v), 0)));
  const monthName = (m: string) => dateLabel(`${m}-01`, { month: 'short', year: 'numeric' });

  const heat = heatmap(data.shifts);
  // Shade between the lowest and highest rate so differences stay visible.
  const rates = heat.flatMap((r) => r.cells.flatMap((cell) => (cell.hourly === null ? [] : [cell.hourly])));
  const heatMin = Math.min(...rates);
  const heatSpan = Math.max(...rates) - heatMin || 1;

  const points = data.shifts.filter((sh) => shiftHours(sh) > 0).map((sh) => ({ id: sh.id, date: sh.date, hours: shiftHours(sh), gross: shiftGross(sh) }));
  const pay = scale(points.map((p) => p.gross));
  const maxHours = Math.max(1, Math.ceil(Math.max(0, ...points.map((p) => p.hours))));
  const hx = (h: number) => PAD.left + (h / maxHours) * (W - PAD.left - PAD.right - 8);

  const weekAxis = weeks.map((w, i) => i % 3 === 2 && <text key={w.start} x={x(i)} y={H - 6} textAnchor="middle">{week(w.start)}</text>);

  return (
    <section>
      <h2>Trends</h2>

      <Card title="Net profit by week, last 12 weeks" readout={a} head={['Week of', 'Gross', 'Net', 'Hours']} rows={weeks.map((w) => [week(w.start), money(w.gross), money(w.net), num(w.hours)])}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weekly net profit">
          <Grid {...net} />
          {weeks.map((w, i) => (
            <g key={w.start} {...pick(setA, `Week of ${week(w.start)}: ${money(w.net)} net`)}>
              <rect className={s.hit} x={x(i) - slot / 2} y={0} width={slot} height={H} />
              <rect className={s.accent} x={x(i) - slot * 0.32} width={slot * 0.64} y={Math.min(net.y(w.net), net.y(0))} height={Math.abs(net.y(w.net) - net.y(0))} rx={3} />
            </g>
          ))}
          {weekAxis}
        </svg>
      </Card>

      <Card title="Net per active hour by week" readout={b} head={['Week of', 'Net per hour']} rows={weeks.map((w) => [week(w.start), w.netHourly === null ? 'n/a' : money(w.netHourly)])}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weekly net hourly rate">
          <Grid {...hourly} />
          {weeks.map((w, i) => {
            const next = weeks[i + 1];
            // Weeks without hours leave a gap rather than dropping the line to zero.
            return w.netHourly !== null && next?.netHourly != null && <line key={w.start} className={s.line} x1={x(i)} y1={hourly.y(w.netHourly)} x2={x(i + 1)} y2={hourly.y(next.netHourly)} />;
          })}
          {weeks.map((w, i) => (
            <g key={w.start} {...pick(setB, `Week of ${week(w.start)}: ${w.netHourly === null ? 'no hours' : `${money(w.netHourly)} per hour`}`)}>
              <rect className={s.hit} x={x(i) - slot / 2} y={0} width={slot} height={H} />
              {w.netHourly !== null && <circle className={s.dot} cx={x(i)} cy={hourly.y(w.netHourly)} r={5} />}
            </g>
          ))}
          {weekAxis}
        </svg>
      </Card>

      <Card title="Where your money comes from" readout={c} head={['Month', ...SOURCES]} rows={mix.map((m) => [monthName(m.month), ...m.values.map(money)])}>
        <ul className={s.legend}>{SOURCES.map((name, i) => <li key={name}><i className={s[`c${i}`]} />{name}</li>)}</ul>
        {mix.map((m) => {
          const total = m.values.reduce((t, v) => t + v, 0);
          return (
            <div key={m.month} className={s.mixRow}>
              <span>{monthName(m.month)}</span>
              <div className={s.stack}>
                {m.values.map((v, i) => v > 0 && <button key={i} type="button" className={s[`c${i}`]} style={{ width: `${(v / mixMax) * 100}%` }} aria-label={`${SOURCES[i]} ${money(v)}`} {...pick(setC, `${monthName(m.month)} ${SOURCES[i]}: ${money(v)}`)} />)}
              </div>
              <b className="num">{money(total)}</b>
            </div>
          );
        })}
      </Card>

      <Card title="Gross per hour by day and start time" readout={d} head={['Day', ...START_BUCKETS]} rows={heat.map((r) => [r.day, ...r.cells.map((cell) => (cell.hourly === null ? 'n/a' : `${money(cell.hourly)} (${cell.count})`))])}>
        <div className={s.heat}>
          <span />
          {START_BUCKETS.map((name) => <span key={name}>{name}</span>)}
          {heat.map((r) => [
            <span key={r.day}>{r.day.slice(0, 3)}</span>,
            ...r.cells.map((cell, i) => (
              <button
                key={`${r.day}${i}`}
                type="button"
                className="num"
                style={cell.hourly === null ? undefined : { background: `color-mix(in srgb, var(--accent) ${Math.round(8 + ((cell.hourly - heatMin) / heatSpan) * 42)}%, var(--card))` }}
                {...pick(setD, `${r.day}, ${START_BUCKETS[i]}: ${cell.hourly === null ? 'no shifts' : `${money(cell.hourly)} per hour from ${cell.count} shift${cell.count === 1 ? '' : 's'}`}`)}
              >
                {cell.hourly === null ? '·' : `$${num(cell.hourly, 0)}`}
              </button>
            )),
          ])}
        </div>
      </Card>

      <Card title="Shift length against gross pay" readout={e} head={['Date and shift', 'Hours', 'Gross']} rows={[...points].sort((p, q) => q.date.localeCompare(p.date)).slice(0, 30).map((p, i) => [`${p.date} #${i + 1}`, num(p.hours, 2), money(p.gross)])}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Scatter of active hours and gross pay per shift">
          <Grid {...pay} />
          {points.map((p) => <circle key={p.id} className={s.dot} cx={hx(p.hours)} cy={pay.y(p.gross)} r={5} {...pick(setE, `${week(p.date)}: ${num(p.hours, 2)} h, ${money(p.gross)}`)} />)}
          {Array.from({ length: maxHours + 1 }, (_, h) => (h % Math.ceil(maxHours / 8) === 0 ? <text key={h} x={hx(h)} y={H - 6} textAnchor="middle">{h}h</text> : null))}
        </svg>
      </Card>
    </section>
  );
}
