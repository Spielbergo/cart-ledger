import s from './AnalyticsDashboard.module.css';

/** Lightweight SVG horizontal bars with the value written beside each one. */
export function BarList({ title, rows, format }: { title: string; rows: { label: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <figure className={s.chart}>
      <figcaption>{title}</figcaption>
      {rows.map((r) => (
        <div key={r.label} className={s.barRow}>
          <span>{r.label}</span>
          <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
            <rect width="100" height="10" className={s.track} />
            <rect width={(Math.abs(r.value) / max) * 100} height="10" className={r.value < 0 ? s.negative : s.bar} />
          </svg>
          <b className="num">{format(r.value)}</b>
        </div>
      ))}
    </figure>
  );
}
