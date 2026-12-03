import { useCallback, useEffect, useState } from 'react';
import { Droplets, RefreshCw, Wind } from 'lucide-react';
import { condition, demandReasons, fetchForecast, type Forecast } from '../utils/weather';
import { dateLabel, num } from '../utils/format';
import WeatherIcon from './WeatherIcon';
import s from './WeatherBanner.module.css';

export default function WeatherBanner() {
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    fetchForecast().then(setForecast).catch(() => setError(true));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <section className={s.banner} aria-label="Bridgewater weather">
      <div className={s.now}>
        <strong>Bridgewater, NS</strong>
        {forecast ? (
          <>
            <WeatherIcon code={forecast.current.code} size={26} />
            <span className={`${s.temp} num`}>{num(forecast.current.temp, 0)}°C</span>
            <span>{condition(forecast.current.code).label}</span>
            <span className={`${s.meta} num`}><Droplets size={14} aria-hidden /> {forecast.current.precipProbability}% precip</span>
            <span className={`${s.meta} num`}><Wind size={14} aria-hidden /> {num(forecast.current.wind, 0)} km/h</span>
          </>
        ) : (
          <span>{error ? 'Weather is unavailable right now.' : 'Loading weather...'}</span>
        )}
        <button className="btn small" onClick={load} aria-label="Refresh weather"><RefreshCw size={14} /></button>
      </div>
      {forecast && (
        <ol className={s.strip}>
          {forecast.days.map((d) => {
            const reasons = demandReasons(d);
            return (
              <li key={d.date} className={reasons.length ? s.demand : undefined}>
                <span>{dateLabel(d.date, { weekday: 'short', day: 'numeric' })}</span>
                <WeatherIcon code={d.code} />
                <span className="num">{num(d.high, 0)}° / {num(d.low, 0)}°</span>
                <span className="num muted">{d.precipProbability}%</span>
                {reasons.length > 0 && <em>High demand: {reasons.join(', ')}</em>}
              </li>
            );
          })}
        </ol>
      )}
      <p className={s.credit}>Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a></p>
    </section>
  );
}
