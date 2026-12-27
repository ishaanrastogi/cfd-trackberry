import type { DistanceUnit, SpeedUnit } from '../types';
import { distanceFromM, distanceLabel, speedFromMs, speedLabel } from './units';

export function fmtDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '--:--';
  const s = Math.floor(totalSeconds % 60);
  const m = Math.floor((totalSeconds / 60) % 60);
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function fmtSpeed(ms: number | null | undefined, unit: SpeedUnit, digits = 0): string {
  if (ms == null || !Number.isFinite(ms)) return '--';
  return `${speedFromMs(ms, unit).toFixed(digits)} ${speedLabel(unit)}`;
}

export function fmtDistance(m: number | null | undefined, unit: DistanceUnit, digits = 2): string {
  if (m == null || !Number.isFinite(m)) return '--';
  return `${distanceFromM(m, unit).toFixed(digits)} ${distanceLabel(unit)}`;
}

export function fmtSeconds(s: number | null | undefined, digits = 2): string {
  if (s == null || !Number.isFinite(s)) return '--';
  return `${s.toFixed(digits)} s`;
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
export function fmtDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtAgo(ts: number | null, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

export function headingToCompass(deg: number | null): string {
  if (deg == null || !Number.isFinite(deg)) return '--';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

/** Slope in whole percent: phone height is too rough for decimals. */
export function fmtSlope(pct: number): string {
  const n = Math.round(Math.abs(pct));
  return `≈ ${n === 0 ? '' : pct > 0 ? '+' : '−'}${n}%`;
}
