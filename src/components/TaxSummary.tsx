import { Download } from 'lucide-react';
import type { AppData, Settings, YearOdometer } from '../types';
import { CRA_RATE_AFTER, CRA_RATE_FIRST, CRA_TIER_KM, taxSummary } from '../utils/analytics';
import { downloadCsv, expensesCsv, mileageCsv, shiftsCsv } from '../utils/csv';
import { money, num, pct } from '../utils/format';

interface Props {
  data: AppData;
  year: string;
  years: string[];
  onYear: (y: string) => void;
  onSettings: (patch: Partial<Settings>) => void;
}

export default function TaxSummary({ data, year, years, onYear, onSettings }: Props) {
  const t = taxSummary(data, year);
  const odo: YearOdometer = data.settings.odometers[year] ?? { start: null, current: null };

  const odoField = (key: keyof YearOdometer, label: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number" min="0" inputMode="decimal" value={odo[key] ?? ''}
        onChange={(e) => onSettings({ odometers: { ...data.settings.odometers, [year]: { ...odo, [key]: e.target.value === '' ? null : Number(e.target.value) } } })}
      />
    </label>
  );
  const numberSetting = (key: 'phoneBusinessPct', label: string) => (
    <label className="field">
      <span>{label}</span>
      <input type="number" min="0" max="100" value={data.settings[key]} onChange={(e) => onSettings({ [key]: Math.min(100, Math.max(0, Number(e.target.value))) })} />
    </label>
  );

  return (
    <section>
      <div className="toolbar">
        <h2>Tax and export</h2>
        <label>Tax year <select value={year} onChange={(e) => onYear(e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
      </div>

      <h3>Vehicle odometer and settings</h3>
      <div className="grid2">
        {odoField('start', `Odometer on 1 January ${year} (km)`)}
        {odoField('current', 'Current or year-end odometer (km)')}
        {numberSetting('phoneBusinessPct', 'Phone business use (%)')}
        <label className="field">
          <span>Default HST rate for new expenses</span>
          <select value={data.settings.hstRate} onChange={(e) => onSettings({ hstRate: Number(e.target.value) })}>
            <option value={14}>14% (from 1 April 2025)</option>
            <option value={15}>15% (earlier purchases)</option>
          </select>
        </label>
      </div>
      <label className="checkRow">
        <input type="checkbox" checked={data.settings.hstRegistered} onChange={(e) => onSettings({ hstRegistered: e.target.checked })} />
        I am GST/HST registered (exclude recoverable HST from expense costs)
      </label>
      {t.ctx.odometerWarning && <p className="notice">{t.ctx.odometerWarning}</p>}

      <div className="stats">
        <div><small>YTD gross income</small><strong className="num">{money(t.gross)}</strong></div>
        <div><small>YTD expenses paid</small><strong className="num">{money(t.expenseTotal)}</strong></div>
        <div><small>HST in those expenses</small><strong className="num">{money(t.hstPaid)}</strong></div>
        <div><small>YTD business km</small><strong className="num">{num(t.ctx.businessKm)}</strong></div>
        <div><small>Total km</small><strong className="num">{t.ctx.totalKm === null ? 'n/a' : num(t.ctx.totalKm)}</strong></div>
        <div><small>Business-use %</small><strong className="num">{pct(t.ctx.businessPct)}</strong></div>
        <div><small>Prorated vehicle deduction</small><strong className="num">{t.vehicleDeduction === null ? 'n/a' : money(t.vehicleDeduction)}</strong></div>
        <div><small>Direct non-vehicle expenses</small><strong className="num">{money(t.otherDeduction)}</strong></div>
        <div><small>Estimated net business income</small><strong className="num">{money(t.netEstimate)}</strong></div>
      </div>

      <h3>Expenses by category</h3>
      <div className="tableWrap">
        <table>
          <thead><tr><th>Category</th><th>Before HST</th><th>HST</th><th>Total</th></tr></thead>
          <tbody>
            {[...t.byCategory].map(([c, r]) => (
              <tr key={c}><th scope="row">{c}</th><td>{money(r.total - r.hst)}</td><td>{money(r.hst)}</td><td>{money(r.total)}</td></tr>
            ))}
            {t.byCategory.size === 0 && <tr><td colSpan={4}>No expenses in {year}.</td></tr>}
          </tbody>
        </table>
      </div>

      <h3>How the T2125 vehicle deduction works</h3>
      <p>
        Self-employed shoppers generally claim actual motor vehicle expenses: add up the year's costs, then multiply by business km divided by total km.
        That is why you record both a logbook and your total odometer. Vehicle costs here are fuel, maintenance, tires and washes.
      </p>
      <p>
        This app does not track insurance, registration, loan interest, lease costs or capital cost allowance. Those may also be claimable, so give them to your preparer.
        Parking for business trips is counted in full. Only enter parking and tolls that were for work.
      </p>
      <div className="notice">
        <strong>Reference comparison only: {money(t.benchmark)}</strong>
        <p>
          {num(t.ctx.businessKm)} business km at the 2026 CRA benchmark of ${CRA_RATE_FIRST.toFixed(2)} for the first {CRA_TIER_KM.toLocaleString('en-CA')} km and ${CRA_RATE_AFTER.toFixed(2)} after.
          This is the limit for tax-exempt employee allowances. It is not a deduction method for your T2125.
          {year !== '2026' && ' The 2026 rates are shown even though you selected another year.'}
        </p>
      </div>
      <p className="muted">These are estimates for record keeping, not tax advice. Keep original receipts and confirm your claim with the CRA guide or an accountant.</p>

      <h3>CSV export for {year}</h3>
      <div className="toolbar">
        <button className="btn" onClick={() => downloadCsv(`cartledger-shifts-${year}.csv`, shiftsCsv(data, year))}><Download size={16} /> Shifts</button>
        <button className="btn" onClick={() => downloadCsv(`cartledger-mileage-logbook-${year}.csv`, mileageCsv(data, year))}><Download size={16} /> Mileage logbook</button>
        <button className="btn" onClick={() => downloadCsv(`cartledger-expenses-${year}.csv`, expensesCsv(data, year))}><Download size={16} /> Expenses and HST</button>
      </div>
    </section>
  );
}
