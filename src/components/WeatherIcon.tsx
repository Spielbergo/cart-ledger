import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Snowflake, Sun } from 'lucide-react';
import { condition } from '../utils/weather';

const ICONS = {
  clear: Sun, partly: CloudSun, cloud: Cloud, fog: CloudFog, drizzle: CloudDrizzle,
  rain: CloudRain, freezing: Snowflake, snow: CloudSnow, storm: CloudLightning,
};

export default function WeatherIcon({ code, size = 18 }: { code: number; size?: number }) {
  const { kind, label } = condition(code);
  const Icon = ICONS[kind];
  return (
    <span role="img" aria-label={label} title={label} style={{ display: 'inline-flex' }}>
      <Icon size={size} aria-hidden />
    </span>
  );
}
