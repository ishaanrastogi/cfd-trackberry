import type { RunResult, TestDefinition } from '../types';
import { kmhToMs } from './units';
import type { PerfSample } from './performance';
import { refineLaunchStart, refineSpeedCrossing, type ImuPoint, type V3 } from './fusion';

/**
 * Sharpen a completed GPS run with motion-sensor data:
 *  - start: the moment the car actually moved (standing starts only),
 *  - finish: when the target speed was reached between the two GPS fixes around it (speed tests, needs the
 *    learned forward axis).
 * Only adjusts within the GPS bracket, so the GPS result stays the reference. Returns the input unchanged
 * when the motion data is not clear enough.
 */
export function refineRunWithSensors(r: RunResult, samples: PerfSample[], def: TestDefinition, launchKmh: number, imu: ImuPoint[], forward: V3 | null): RunResult {
  if (!r.completed || r.startT == null || r.endT == null || imu.length < 30) return r;
  const standing = def.kind === 'distance' || (def.fromKmh ?? 0) <= 0;
  let start = r.startT, end = r.endT;
  let startShift: number | null = null, endShift: number | null = null;

  if (standing) {
    const s = refineLaunchStart(r.startT, kmhToMs(launchKmh), imu);
    if (s != null) { startShift = (s - r.startT) / 1000; start = s; }
  }
  if (def.kind === 'speed' && forward) {
    const level = kmhToMs(def.toKmh ?? 100);
    const k = samples.findIndex((p, i) => i > 0 && p.t >= r.endT! - 1 && samples[i - 1].speed < level && p.speed >= level);
    if (k > 0) {
      const e = refineSpeedCrossing({ t: samples[k - 1].t, speed: samples[k - 1].speed }, { t: samples[k].t, speed: samples[k].speed }, level, forward, imu);
      if (e != null) { endShift = (e - r.endT) / 1000; end = e; }
    }
  }
  if (startShift == null && endShift == null) return r;
  const elapsedS = (end - start) / 1000;
  if (!(elapsedS > 0)) return r;
  const dStart = (r.startT - start) / 1000; // splits are measured from the start
  return {
    ...r,
    elapsedS,
    startT: start,
    endT: end,
    startEstimated: startShift != null ? false : r.startEstimated,
    endEstimated: endShift != null ? false : r.endEstimated,
    avgAccelMs2: r.avgAccelMs2 != null && r.elapsedS ? (r.avgAccelMs2 * r.elapsedS) / elapsedS : r.avgAccelMs2,
    splits: r.splits.map((s) => ({ ...s, elapsedS: s.elapsedS + dStart })),
    fusion: { startShiftS: startShift, endShiftS: endShift, gpsElapsedS: r.elapsedS },
  };
}
