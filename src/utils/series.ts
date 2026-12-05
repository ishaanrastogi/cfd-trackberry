import type { RunSample, TripSample, SpeedUnit } from '../types';
import { speedFromMs } from './units';

export interface Pt { x: number; y: number }

/** Speed vs time (s from t0). */
export function speedTime(samples: { t: number; speed: number }[], t0: number, unit: SpeedUnit): Pt[] {
  return samples.map((s) => ({ x: (s.t - t0) / 1000, y: speedFromMs(s.speed, unit) }));
}

/** Cumulative distance (m) by trapezoidal integration of recorded speed, from time t0. */
export function speedDistance(samples: { t: number; speed: number }[], t0: number, unit: SpeedUnit): Pt[] {
  const out: Pt[] = [];
  let d = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (i > 0) {
      const a = samples[i - 1];
      if (s.t > t0) {
        const ta = Math.max(a.t, t0);
        d += ((a.speed + s.speed) / 2) * ((s.t - ta) / 1000);
      }
    }
    if (s.t >= t0) out.push({ x: d, y: speedFromMs(s.speed, unit) });
  }
  return out;
}

/** Acceleration (g) between consecutive samples, plotted at segment midpoints. Not smoothed. */
export function accelTime(samples: { t: number; speed: number }[], t0: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const dt = (b.t - a.t) / 1000;
    if (dt < 0.05 || dt > 3) continue;
    out.push({ x: ((a.t + b.t) / 2 - t0) / 1000, y: (b.speed - a.speed) / dt / 9.80665 });
  }
  return out;
}

export function tripSpeedTime(samples: TripSample[], unit: SpeedUnit): Pt[] {
  if (!samples.length) return [];
  const t0 = samples[0].t;
  return samples.map((s) => ({ x: (s.t - t0) / 60000, y: speedFromMs(s.speed, unit) }));
}

export function tripSpeedDistance(samples: TripSample[], unit: SpeedUnit, km = true): Pt[] {
  return samples.map((s) => ({ x: km ? s.cumDistance / 1000 : s.cumDistance / 1609.344, y: speedFromMs(s.speed, unit) }));
}

export function runSamplesForChart(samples: RunSample[]) {
  return samples.map((s) => ({ t: s.t, speed: s.speed }));
}
