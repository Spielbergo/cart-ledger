import { Flame } from 'lucide-react';
import type { AppData, DayWeather, Settings } from '../types';
import { byStore, byWeather, offDayStats, byWeekday, byWindow, fuelEfficiency, pacing, yearContext, type DaySummary, type GroupStat } from '../utils/analytics';
import { money, num, pct, todayISO } from '../utils/format';
import { BarList } from './Charts';
import TrendCharts from './TrendCharts';
import s from './AnalyticsDashboard.module.css';

interface Props {
  data: AppData;
  days: Map<string, DaySummary>;
  weather: Record<string, DayWeather>;
  onSettings: (patch: Partial<Settings>) => void;
}

const MIN_SAMPLE = 3;

function StatTable({ rows, first, unit }: { rows: GroupStat[]; first: string; unit: string }) {
  return (
    <div className="tableWrap">
      <table>
        <thead>
          <tr><th>{first}</th><th>{unit}</th><th>Avg gross</th><th>Avg net</th><th>Gross $/hr</th><th>Net $/hr</th><th>Tip % of gross</th><th>Tip to batch</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.count < MIN_SAMPLE ? s.thin : undefined}>
              <th scope="row">{r.label}</th>
              <td>{r.count}</td>
              <td>{r.count ? money(r.avgGross) : 'n/a'}</td>
              <td>{r.count ? money(r.avgNet) : 'n/a'}</td>
              <td>{r.hourly === null ? 'n/a' : money(r.hourly)}</td>
              <td>{r.netHourly === null ? 'n/a' : money(r.netHourly)}</td>
              <td>{pct(r.tipPct)}</td>
              <td>{pct(r.tipToBatch)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const winner = (rows: GroupStat[]) => rows.filter((r) => r.count >= MIN_SAMPLE).sort((a, b) => b.avgNet - a.avgNet)[0];

export default function AnalyticsDashboard({ data, days, weather, onSettings }: Props) {
  const today = todayISO();
  const p = pacing(data, days, today);
  const weekday = byWeekday(data, days);
  const windows = byWindow(data, days);
  const wx = byWeather(data, days, weather);
  const stores = byStore(data, days);
  const fuel = fuelEfficiency(data.expenses);
  const ctx = yearContext(data, today.slice(0, 4));
  const [dry, wet] = wx;
  const off = offDayStats(data);
  const bestDay = winner(weekday);
  const bestWindow = winner(windows);
  const tagged = data.shifts.filter((x) => weather[x.date]);
  const demo = tagged.some((x) => weather[x.date].source === 'demo');

  const goal = (label: string, value: number, key: 'dailyTarget' | 'weeklyTarget') => {
    const target = data.settings[key];
    return (
      <div className={s.goal}>
        <label>
          {label} net target ($)
          <input type="number" min="0" inputMode="decimal" value={target || ''} onChange={(e) => onSettings({ [key]: Math.max(0, Number(e.target.value)) })} />
        </label>
        <progress max={target || 1} value={Math.max(0, Math.min(value, target || 1))} aria-label={`${label} progress`} />
        <span className="num">{money(value)} of {money(target)} ({target ? num((value / target) * 100, 0) : 0}%)</span>
      </div>
    );
  };

  return (
    <section>
      <h2>Goal pacing</h2>
      <div className={s.goals}>
        {goal('Daily', p.todayNet, 'dailyTarget')}
        {goal('Weekly', p.weekNet, 'weeklyTarget')}
      </div>
      <div className="stats">
        <div><small>Earning streak</small><strong className="num"><Flame size={16} aria-hidden /> {p.workStreak} {p.workStreak === 1 ? 'day' : 'days'}</strong></div>
        <div><small>Daily target streak</small><strong className="num">{p.targetStreak} {p.targetStreak === 1 ? 'day' : 'days'}</strong></div>
        <div><small>Month to date net</small><strong className="num">{money(p.monthNet)}</strong></div>
        <div><small>Projected month net</small><strong className="num">{money(p.projectedMonth)}</strong></div>
      </div>
      <p className="muted">
        Projection assumes the rest of the month matches your daily average so far. Net subtracts business km at your yearly vehicle cost per km, plus the business share of other expenses.
      </p>
      {ctx.odometerWarning && <p className="notice">{ctx.odometerWarning} Until then, net figures may leave out {ctx.fuelEstimate ? 'maintenance and washes' : 'vehicle costs'}.</p>}

      <h2>Your car's fuel use</h2>
      <div className="grid2">
        {([['fuelL100', 'Fuel consumption (L/100km)', 'e.g. 8.5'], ['fuelPrice', 'Gas price ($/L)', 'Average of receipts']] as const).map(([key, label, hint]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <input type="number" min="0" step="any" inputMode="decimal" placeholder={hint} value={data.settings[key] || ''} onChange={(e) => onSettings({ [key]: Math.max(0, Number(e.target.value)) })} />
          </label>
        ))}
      </div>
      <div className="stats">
        <div>
          <small>Fuel economy {data.settings.fuelL100 > 0 ? '(entered)' : '(from fills)'}</small>
          <strong className="num">{data.settings.fuelL100 > 0 ? `${num(data.settings.fuelL100)} L/100km` : fuel ? `${num(fuel.l100)} L/100km` : 'n/a'}</strong>
        </div>
        <div><small>Fuel cost per business km</small><strong className="num">{ctx.fuelCostPerBusinessKm === null ? 'n/a' : `$${num(ctx.fuelCostPerBusinessKm, 3)}`}</strong></div>
        <div><small>Vehicle cost per business km</small><strong className="num">{ctx.totalKm === null && !ctx.fuelEstimate ? 'n/a' : `$${num(ctx.vehicleCostPerKm, 3)}`}</strong></div>
      </div>
      <p className="muted">
        {ctx.fuelEstimate
          ? `Daily net uses an estimate of ${num(ctx.fuelEstimate.l100)} L/100km at $${num(ctx.fuelEstimate.price, 3)}/L, applied to all of ${today.slice(0, 4)}.`
          : data.settings.fuelL100 > 0
            ? 'Enter a gas price, or log a fuel receipt with litres, to turn your consumption into a cost.'
            : 'Enter your consumption above, or log two full-tank fills with odometer readings.'}{' '}
        Your tax deduction always uses actual receipts.
      </p>

      <h2>Best day of the week</h2>
      {bestDay && <p className={s.answer}>{bestDay.label} has your highest average net: {money(bestDay.avgNet)} per day worked.</p>}
      <BarList title="Average net per day worked" rows={weekday.filter((r) => r.count).map((r) => ({ label: r.label, value: r.avgNet }))} format={money} />
      <StatTable rows={weekday} first="Day" unit="Days" />

      <h2>Best shift window</h2>
      {bestWindow && <p className={s.answer}>{bestWindow.label} leads with {money(bestWindow.avgNet)} average net per shift.</p>}
      <BarList title="Net per hour by start time" rows={windows.map((r) => ({ label: r.label, value: r.netHourly ?? 0 }))} format={money} />
      <StatTable rows={windows} first="Window" unit="Shifts" />

      <h2>Weather impact</h2>
      {dry.count >= MIN_SAMPLE && wet.count >= MIN_SAMPLE && dry.avgGross > 0 && (
        <p className={s.answer}>
          Rain and snow days average {money(Math.abs(wet.avgGross - dry.avgGross))} {wet.avgGross >= dry.avgGross ? 'more' : 'less'} gross than dry days.
        </p>
      )}
      <StatTable rows={wx} first="Conditions" unit="Days" />
      <p className="muted">
        Wet means at least 1 mm of precipitation, 0.2 cm of snow, or freezing rain. {tagged.length} of {data.shifts.length} shifts have weather.
        {demo && ' Some weather shown is invented demo data.'}
      </p>

      <h2>Store and zone leaderboard</h2>
      <BarList title="Average gross per shift" rows={stores.map((r) => ({ label: r.label, value: r.avgGross }))} format={money} />
      <StatTable rows={stores} first="Store" unit="Shifts" />
      <p className="muted">Faded rows have fewer than {MIN_SAMPLE} samples and are not used for the headline answers.</p>

      <h2>Days without deliveries</h2>
      <div className="stats">
        <div><small>Days worked</small><strong className="num">{off.worked}</strong></div>
        <div><small>No offers</small><strong className="num">{off.none}</strong></div>
        <div><small>Offers not worth it</small><strong className="num">{off.notWorth}</strong></div>
      </div>
      <div className="tableWrap">
        <table>
          <thead><tr><th>Day</th><th>Worked</th><th>No offers</th><th>Not worth it</th></tr></thead>
          <tbody>{off.rows.map((r) => <tr key={r.day}><th scope="row">{r.day}</th><td>{r.worked}</td><td>{r.none}</td><td>{r.notWorth}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="muted">Mark days on the Calendar tab. Averages above cover days worked only.</p>

      <TrendCharts data={data} days={days} today={today} />
    </section>
  );
}
