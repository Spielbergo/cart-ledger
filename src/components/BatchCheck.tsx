import { useState } from 'react';
import type { AppData, OffReason, Settings } from '../types';
import { yearContext } from '../utils/analytics';
import { checkOffer } from '../utils/batch';
import { money, num, todayISO } from '../utils/format';
import s from './BatchCheck.module.css';

interface Props {
  data: AppData;
  onSettings: (patch: Partial<Settings>) => void;
  onMark: (date: string, reason: OffReason | null) => void;
}

const OFFER = [
  ['pay', 'Offered pay, tip included ($)'],
  ['tip', 'Tip part of that ($)'],
  ['km', 'Offer distance (km)'],
  ['returnKm', 'Extra km to get back'],
  ['items', 'Items'],
  ['orders', 'Orders (drop offs)'],
] as const;

const SETTINGS = [
  ['minHourly', 'Minimum net per hour ($)'],
  ['minPerKm', 'Minimum net per km ($)'],
  ['fuelL100', 'Car fuel use (L/100km)'],
  ['fuelPrice', 'Gas price ($/L)'],
  ['minutesPerItem', 'Shopping minutes per item'],
  ['driveSpeed', 'Average driving speed (km/h)'],
  ['minutesPerOrder', 'Checkout and drop off minutes per order'],
] as const;

const VERDICTS = { take: 'Worth taking', borderline: 'Borderline', skip: 'Skip it' };
const empty = { pay: '', tip: '', km: '', returnKm: '', items: '', orders: '1' };

export default function BatchCheck({ data, onSettings, onMark }: Props) {
  const [form, setForm] = useState(empty);
  const today = todayISO();
  const ctx = yearContext(data, today.slice(0, 4));
  const n = (v: string) => Math.max(0, Number(v) || 0);
  const offer = { pay: n(form.pay), tip: n(form.tip), km: n(form.km), returnKm: n(form.returnKm), items: n(form.items), orders: n(form.orders) };
  const result = offer.pay > 0 && offer.km > 0 ? checkOffer(offer, { ...data.settings, costPerKm: ctx.vehicleCostPerKm }) : null;
  const workedToday = data.shifts.some((x) => x.date === today);
  const markedSkip = data.offdays.some((o) => o.date === today && o.reason === 'not-worth');

  return (
    <section>
      <h2>Is this batch worth it?</h2>
      <div className="grid2">
        {OFFER.map(([key, label]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <input type="number" min="0" step="any" inputMode="decimal" value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
          </label>
        ))}
      </div>

      {ctx.vehicleCostPerKm === 0 && <p className="notice">Driving cost is currently $0. Enter your fuel use and gas price under Assumptions below.</p>}

      <div aria-live="polite">
        {result ? (
          <>
            <p className={`${s.verdict} ${s[result.verdict]}`}>{VERDICTS[result.verdict]}</p>
            <div className="stats">
              <div><small>Net after driving</small><strong className="num">{money(result.net)}</strong></div>
              <div><small>Net per hour</small><strong className="num">{result.hourly === null ? 'n/a' : money(result.hourly)}</strong></div>
              <div><small>Net per km</small><strong className="num">{result.perKm === null ? 'n/a' : money(result.perKm)}</strong></div>
              <div><small>Estimated time</small><strong className="num">{num(result.minutes, 0)} min</strong></div>
              <div><small>Driving cost, {num(result.km)} km</small><strong className="num">{money(result.vehicleCost)}</strong></div>
              <div><small>Pay needed to meet targets</small><strong className="num">{money(result.needed)}</strong></div>
            </div>
            {offer.tip > 0 && <p className="muted">If the tip were removed, you would net {money(result.netWithoutTip)}.</p>}
          </>
        ) : (
          <p className="muted">Enter at least the pay and distance.</p>
        )}
      </div>

      <div className="toolbar">
        <button className="btn" onClick={() => setForm(empty)}>Clear</button>
        {!workedToday && (
          <button className="btn" disabled={markedSkip} onClick={() => onMark(today, 'not-worth')}>
            {markedSkip ? 'Today is marked not worth it' : 'Mark today as not worth it'}
          </button>
        )}
      </div>

      <h3>Assumptions and targets</h3>
      <div className="grid2">
        {SETTINGS.map(([key, label]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <input type="number" min="0" step="any" inputMode="decimal" value={data.settings[key] || ''} onChange={(e) => onSettings({ [key]: Math.max(0, Number(e.target.value)) })} />
          </label>
        ))}
      </div>
      <p className="muted">
        Driving cost is ${num(ctx.vehicleCostPerKm, 3)} per km. Time is an estimate from the assumptions above, so adjust them until it matches your real shifts. Waiting, heavy items and traffic are not included.
      </p>
    </section>
  );
}
