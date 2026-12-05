// Controlled synthetic GPS fixtures for automated tests ONLY.
// These are never used by the application at runtime.
import { destination } from '../src/utils/geo';
import type { RawFix } from '../src/types';
import type { PerfSample } from '../src/utils/performance';

export interface ProfileOpts {
  hz: number;
  /** Constant acceleration in m/s². */
  accel: number;
  /** Seconds stationary before launch. */
  preRoll: number;
  /** Total seconds to generate. */
  duration: number;
  startSpeed?: number;
  accuracy?: number;
  /** Device does not provide speed (forces derived speed). */
  noDeviceSpeed?: boolean;
  /** Drop samples in [from,to) seconds to simulate signal loss. */
  dropout?: [number, number];
  t0?: number;
}

/** Generate fixes for a vehicle accelerating constantly due north from a known point. */
export function constantAccelFixes(o: ProfileOpts): RawFix[] {
  const out: RawFix[] = [];
  const t0 = o.t0 ?? 1_700_000_000_000;
  const start: [number, number] = [51.5, -0.12];
  const v0 = o.startSpeed ?? 0;
  const n = Math.round(o.duration * o.hz);
  for (let i = 0; i <= n; i++) {
    const t = i / o.hz;
    if (o.dropout && t >= o.dropout[0] && t < o.dropout[1]) continue;
    const tm = Math.max(0, t - o.preRoll);
    const v = t < o.preRoll ? v0 : v0 + o.accel * tm;
    const d = t < o.preRoll ? 0 : v0 * tm + 0.5 * o.accel * tm * tm;
    const [lat, lon] = destination(start[0], start[1], 0, d);
    out.push({
      t: t0 + Math.round(t * 1000),
      lat,
      lon,
      accuracy: o.accuracy ?? 3,
      altitude: null,
      speed: o.noDeviceSpeed ? null : v,
      heading: v > 0 ? 0 : null,
    });
  }
  return out;
}

export function toPerf(fixes: RawFix[]): PerfSample[] {
  return fixes.map((f) => ({ t: f.t, speed: f.speed ?? 0, accuracy: f.accuracy, speedSource: 'gps' as const, lat: f.lat, lon: f.lon }));
}
