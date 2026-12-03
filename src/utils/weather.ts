import type { DayWeather } from '../types';
import { addDays, daysBetween, todayISO } from './format';

const LOCATION = 'latitude=44.3784&longitude=-64.5186&timezone=America%2FHalifax';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum';
/** The archive lags by about 5 days, so newer dates come from the forecast endpoint. */
const ARCHIVE_LAG = 7;
const CACHE_KEY = 'cartledger.weather.v1';

export type Condition = 'clear' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'freezing' | 'snow' | 'storm';

export function condition(code: number): { kind: Condition; label: string } {
  if (code === 0) return { kind: 'clear', label: 'Clear' };
  if (code <= 2) return { kind: 'partly', label: 'Partly cloudy' };
  if (code === 3) return { kind: 'cloud', label: 'Overcast' };
  if (code <= 48) return { kind: 'fog', label: 'Fog' };
  if (code === 56 || code === 57 || code === 66 || code === 67) return { kind: 'freezing', label: 'Freezing rain' };
  if (code <= 55) return { kind: 'drizzle', label: 'Drizzle' };
  if (code <= 65 || (code >= 80 && code <= 82)) return { kind: 'rain', label: 'Rain' };
  if (code <= 77 || code === 85 || code === 86) return { kind: 'snow', label: 'Snow' };
  return { kind: 'storm', label: 'Thunderstorm' };
}

export const isWet = (w: DayWeather): boolean =>
  w.precipitation >= 1 || w.snowfall >= 0.2 || condition(w.code).kind === 'freezing';

export interface ForecastDay extends DayWeather {
  precipProbability: number;
  windMax: number;
}

export function demandReasons(d: ForecastDay): string[] {
  const kind = condition(d.code).kind;
  const out: string[] = [];
  if (kind === 'freezing') out.push('Freezing rain');
  if (kind === 'snow' || d.snowfall >= 1) out.push('Snow');
  if (kind === 'rain' || kind === 'storm' || (d.precipitation >= 5 && d.snowfall < 1)) out.push('Rain');
  if (d.high <= -5) out.push('Cold snap');
  if (d.windMax >= 50) out.push('High wind');
  return out;
}

export interface Forecast {
  current: { temp: number; wind: number; code: number; precipProbability: number };
  days: ForecastDay[];
}

async function getJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`);
  return res.json();
}

export async function fetchForecast(): Promise<Forecast> {
  const j = await getJson(
    `${FORECAST}?${LOCATION}&current=temperature_2m,wind_speed_10m,weather_code&hourly=precipitation_probability` +
      `&daily=${DAILY},precipitation_probability_max,wind_speed_10m_max&forecast_days=7`,
  );
  const hour = String(j.current.time).slice(0, 13);
  const i = (j.hourly.time as string[]).findIndex((t) => t.startsWith(hour));
  const today = todayISO();
  return {
    current: {
      temp: j.current.temperature_2m,
      wind: j.current.wind_speed_10m,
      code: j.current.weather_code,
      precipProbability: j.hourly.precipitation_probability[Math.max(0, i)] ?? 0,
    },
    days: parseDaily(j, 'recent', today).map((d) => {
      const k = (j.daily.time as string[]).indexOf(d.date);
      return { ...d, precipProbability: j.daily.precipitation_probability_max[k] ?? 0, windMax: j.daily.wind_speed_10m_max[k] ?? 0 };
    }),
  };
}

function parseDaily(j: any, source: 'archive' | 'recent', today: string): DayWeather[] {
  const d = j.daily;
  return (d.time as string[]).flatMap((date, i) =>
    d.temperature_2m_max[i] == null || d.weather_code[i] == null
      ? []
      : [{
          date,
          code: d.weather_code[i],
          high: d.temperature_2m_max[i],
          low: d.temperature_2m_min[i],
          precipitation: d.precipitation_sum[i] ?? 0,
          snowfall: d.snowfall_sum[i] ?? 0,
          source,
          fetchedOn: today,
        }],
  );
}

export function loadWeatherCache(): Record<string, DayWeather> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function saveWeatherCache(cache: Record<string, DayWeather>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* The cache can always be fetched again, so a full quota is not fatal. */
  }
}

/** Demo and provisional values are replaced; archive values are final. */
export function needsFetch(date: string, cached: DayWeather | undefined, today: string): boolean {
  if (date > today) return false;
  if (!cached || cached.source === 'demo') return true;
  if (cached.source === 'archive') return false;
  if (date === today) return cached.fetchedOn !== today;
  return cached.fetchedOn <= date || (daysBetween(date, today) > ARCHIVE_LAG && daysBetween(date, cached.fetchedOn) <= ARCHIVE_LAG);
}

export async function fetchHistory(dates: string[]): Promise<DayWeather[]> {
  const today = todayISO();
  const cutoff = addDays(today, -ARCHIVE_LAG);
  const sorted = [...new Set(dates)].filter((d) => d <= today).sort();
  const old = sorted.filter((d) => d < cutoff);
  const recent = sorted.filter((d) => d >= cutoff);
  const out: DayWeather[] = [];
  // One archive request per calendar year keeps responses small.
  for (const year of new Set(old.map((d) => d.slice(0, 4)))) {
    const group = old.filter((d) => d.startsWith(year));
    const j = await getJson(`${ARCHIVE}?${LOCATION}&daily=${DAILY}&start_date=${group[0]}&end_date=${group[group.length - 1]}`);
    out.push(...parseDaily(j, 'archive', today));
  }
  if (recent.length) {
    const j = await getJson(`${FORECAST}?${LOCATION}&daily=${DAILY}&start_date=${recent[0]}&end_date=${recent[recent.length - 1]}`);
    out.push(...parseDaily(j, 'recent', today));
  }
  const wanted = new Set(sorted);
  return out.filter((d) => wanted.has(d.date));
}
