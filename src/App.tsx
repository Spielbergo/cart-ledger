import { useEffect, useMemo, useRef, useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from 'firebase/firestore';
import { firebase } from './firebase';
import { useCloudData } from './useCloudData';
import { claimAutoReload, isStorageError } from './utils/recover';
import { BarChart3, Calendar, Scale, Database, FileText, Plus, Receipt, Upload, Download } from 'lucide-react';
import type { AnyEntry, AppData, DayWeather, EntryKind, ExpenseEntry, MileageEntry, Settings, ShiftEntry, OffReason } from './types';
import { buildDays, yearContext } from './utils/analytics';
import { download } from './utils/csv';
import { buildDemo } from './utils/demo';
import { todayISO } from './utils/format';
import { emptyData, parseData } from './utils/storage';
import { fetchHistory, loadWeatherCache, needsFetch, saveWeatherCache } from './utils/weather';
import BatchCheck from './components/BatchCheck';
import AnalyticsDashboard from './components/AnalyticsDashboard';
import CalendarView from './components/CalendarView';
import EntryList from './components/EntryList';
import EntryModal, { type EntryRequest } from './components/EntryModal';
import ThemeSelect from './components/ThemeSelect';
import TaxSummary from './components/TaxSummary';
import WeatherBanner from './components/WeatherBanner';

type Tab = 'calendar' | 'check' | 'log' | 'insights' | 'tax';
const KEYS = { shift: 'shifts', mileage: 'mileage', expense: 'expenses' } as const;
const TABS = [
  ['calendar', 'Calendar', Calendar],
  ['check', 'Check', Scale],
  ['log', 'Log', Receipt],
  ['insights', 'Insights', BarChart3],
  ['tax', 'Tax', FileText],
] as const;

export default function App({ user }: { user: User }) {
  const { data, change, ready, status, error: syncError } = useCloudData(user.uid);
  const [weather, setWeather] = useState<Record<string, DayWeather>>(loadWeatherCache);
  const [tab, setTab] = useState<Tab>('calendar');
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const [taxYear, setTaxYear] = useState(() => todayISO().slice(0, 4));
  const [request, setRequest] = useState<EntryRequest | null>(null);
  const [message, setMessage] = useState('');
  const [weatherError, setWeatherError] = useState('');
  const [retry, setRetry] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  // A failed local database stops the live listeners for good; only a fresh page restarts them.
  // Reload automatically only before the app has opened, so a half-typed form is never thrown away.
  useEffect(() => {
    if (!ready && isStorageError(syncError) && claimAutoReload()) window.location.reload();
  }, [ready, syncError]);

  useEffect(() => saveWeatherCache(weather), [weather]);

  // Tag every logged date, plus the month being viewed, with real weather.
  const wantedKey = useMemo(() => {
    const today = todayISO();
    const dates = new Set([...data.shifts, ...data.mileage, ...data.expenses, ...data.offdays].map((e) => e.date));
    for (let d = 1; d <= 31; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`;
      if (!Number.isNaN(Date.parse(iso)) && new Date(`${iso}T00:00:00Z`).toISOString().startsWith(iso)) dates.add(iso);
    }
    return [...dates].filter((d) => needsFetch(d, weather[d], today)).sort().join(',');
  }, [data, month, weather]);
  const attempted = useRef(new Set<string>());

  useEffect(() => {
    const dates = wantedKey.split(',').filter((d) => d && !attempted.current.has(d));
    if (!dates.length) return;
    dates.forEach((d) => attempted.current.add(d));
    fetchHistory(dates)
      .then((rows) => {
        setWeatherError('');
        setWeather((w) => ({ ...w, ...Object.fromEntries(rows.map((r) => [r.date, r])) }));
      })
      .catch(() => {
        dates.forEach((d) => attempted.current.delete(d));
        setWeatherError('Historical weather could not be loaded.');
      });
  }, [wantedKey, retry]);

  const days = useMemo(() => buildDays(data), [data]);
  const years = useMemo(
    () => [...new Set([todayISO(), ...data.shifts.map((x) => x.date), ...data.mileage.map((x) => x.date), ...data.expenses.map((x) => x.date)].map((d) => d.slice(0, 4)))].sort().reverse(),
    [data],
  );

  const onSettings = (patch: Partial<Settings>) => change((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const onEdit = (kind: EntryKind, entry: AnyEntry) => setRequest({ kind, entry });
  const onDelete = (kind: EntryKind, id: string) => {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return;
    const key = KEYS[kind];
    change((d) => ({ ...d, [key]: (d[key] as AnyEntry[]).filter((e) => e.id !== id) }));
  };
  const onSave = (kind: EntryKind, entry: AnyEntry) => {
    const key = KEYS[kind];
    change((d) => ({ ...d, [key]: [...(d[key] as (ShiftEntry | MileageEntry | ExpenseEntry)[]).filter((e) => e.id !== entry.id), entry] }));
    setMonth(entry.date.slice(0, 7));
    setRequest(null);
  };

  const hasData = data.shifts.length + data.mileage.length + data.expenses.length + data.offdays.length > 0;

  const loadDemo = () => {
    if (hasData && !window.confirm('This permanently replaces your cloud records on every device with invented demo data. Export a backup first. Continue?')) return;
    const demo = buildDemo(todayISO());
    change(() => demo.data);
    // Real cached weather wins over invented demo weather.
    setWeather((w) => ({ ...demo.weather, ...Object.fromEntries(Object.entries(w).filter(([, v]) => v.source !== 'demo')) }));
    attempted.current.clear();
    setMessage('Demo data loaded. All earnings are invented. Weather is replaced with real values when Open-Meteo is reachable.');
  };

  const importFile = async (file: File) => {
    try {
      const next = parseData(JSON.parse(await file.text()));
      if (hasData && !window.confirm('Replace all cloud records, on every device, with this backup?')) return;
      change(() => next);
      setMessage('Backup imported.');
    } catch (e) {
      setMessage(`Import failed. ${(e as Error).message}`);
    }
  };

  const clearAll = () => {
    if (!window.confirm('Erase all entries on every device and reset targets? This cannot be undone.')) return;
    change((d) => {
      const blank = emptyData();
      Object.keys(d.settings.odometers).forEach((y) => (blank.settings.odometers[y] = { start: null, current: null }));
      return blank;
    });
    setWeather((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => v.source !== 'demo')));
    attempted.current.clear();
    setMessage('All data erased.');
  };

  const onMark = (date: string, reason: OffReason | null) =>
    change((d) => ({ ...d, offdays: [...d.offdays.filter((o) => o.date !== date), ...(reason ? [{ id: date, date, reason }] : [])] }));

  const logOut = async () => {
    const { auth, db } = firebase!;
    // Offline writes never confirm, so give up waiting after a few seconds and ask.
    const synced = await Promise.race([
      waitForPendingWrites(db).then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 4000)),
    ]);
    if (!synced && !window.confirm('Some changes have not reached the cloud and will be lost. Sign out anyway?')) return;
    await signOut(auth);
    // Remove cached records from this device. This fails harmlessly if another tab is open.
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } finally {
      window.location.reload();
    }
  };

  if (!ready) {
    return (
      <main className="auth">
        <p>{syncError || 'Loading your records...'}</p>
        {syncError && (
          <>
            <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
            {isStorageError(syncError) && <p className="muted">You are still signed in. If reloading does not help, close the app completely and open it again.</p>}
            <button className="btn" onClick={() => void logOut()}>Sign out</button>
          </>
        )}
      </main>
    );
  }

  const lastOdometer = data.mileage.length ? Math.max(...data.mileage.map((m) => m.odometerEnd)) : null;

  return (
    <div className="app">
      <header className="masthead">
        <h1>CartLedger</h1>
        <span className="sync" role="status">{status.pending ? 'Waiting to sync' : status.fromCache ? 'Offline copy' : 'Synced'}</span>
        <details className="menu">
          <summary className="btn small">Data and account</summary>
          <div onClick={(e) => e.currentTarget.parentElement?.removeAttribute('open')}>
            <small className="muted">{user.email}</small>
            <ThemeSelect />
            <button className="btn" onClick={loadDemo}><Database size={14} /> Load Demo Data (Bridgewater, NS)</button>
            <button className="btn" onClick={() => void download(`cartledger-backup-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json')}><Download size={14} /> Export JSON</button>
            <button className="btn" onClick={() => fileInput.current?.click()}><Upload size={14} /> Import JSON</button>
            {hasData && <button className="btn" onClick={clearAll}>Erase all</button>}
            <button className="btn" onClick={() => void logOut()}>Sign out</button>
          </div>
        </details>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
      </header>

      <nav className="tabs" aria-label="Sections">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}><Icon size={18} aria-hidden /> {label}</button>
        ))}
      </nav>

      {message && <p className="notice" role="status">{message} <button className="btn small" onClick={() => setMessage('')}>Dismiss</button></p>}
      {syncError && (
        <p className="notice error" role="alert">{syncError} <button className="btn small" onClick={() => window.location.reload()}>Reload</button></p>
      )}
      {weatherError && (
        <p className="notice" role="alert">{weatherError} <button className="btn small" onClick={() => { setWeatherError(''); setRetry((r) => r + 1); }}>Retry</button></p>
      )}

      <main>
        {tab === 'calendar' && (
          <>
            <WeatherBanner />
            <CalendarView data={data} days={days} weather={weather} month={month} onMonth={setMonth} onMark={onMark} onAdd={(date) => setRequest({ kind: 'shift', date })} onEdit={onEdit} onDelete={onDelete} />
          </>
        )}
        {tab === 'check' && <BatchCheck data={data} onSettings={onSettings} onMark={onMark} />}
        {tab === 'log' && (
          <section>
            <div className="toolbar">
              <h2>Log</h2>
              <button className="btn" onClick={() => setRequest({ kind: 'shift' })}>Add shift</button>
              <button className="btn" onClick={() => setRequest({ kind: 'mileage' })}>Add trip</button>
              <button className="btn" onClick={() => setRequest({ kind: 'expense' })}>Add expense</button>
            </div>
            <EntryList shifts={data.shifts} mileage={data.mileage} expenses={data.expenses} days={days} onEdit={onEdit} onDelete={onDelete} />
          </section>
        )}
        {tab === 'insights' && <AnalyticsDashboard data={data} days={days} weather={weather} onSettings={onSettings} />}
        {tab === 'tax' && <TaxSummary data={data} year={taxYear} years={years} onYear={setTaxYear} onSettings={onSettings} />}
      </main>

      <button className="fab" onClick={() => setRequest({ kind: 'shift' })} aria-label="Add entry"><Plus size={24} /></button>

      {request && (
        <EntryModal
          request={request}
          hstRate={data.settings.hstRate}
          lastOdometer={lastOdometer}
          vehicleCostPerKm={(date) => yearContext(data, date.slice(0, 4)).vehicleCostPerKm}
          onSave={onSave}
          shifts={data.shifts}
          onSaveShifts={(entries) => {
            change((d) => ({ ...d, shifts: [...d.shifts, ...entries] }));
            setMonth(entries.map((e) => e.date).sort()[entries.length - 1].slice(0, 7));
            setMessage(`Added ${entries.length} shift${entries.length === 1 ? '' : 's'}.`);
            setRequest(null);
          }}
          onClose={() => setRequest(null)}
        />
      )}
    </div>
  );
}
