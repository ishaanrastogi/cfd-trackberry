/**
 * Advanced launch timing (GPS at ~1 Hz + motion sensors at ~60 Hz).
 *
 *  1. Every crossing (start, splits, finish) is placed between GPS points, never snapped to the next point.
 *  2. Between each pair of GPS points the speed is dead-reckoned from forward acceleration and corrected so
 *     it meets both GPS speeds (GPS stays the reference; sensors only shape the curve in between).
 *  3. The launch moment comes from the accelerometer, requiring a steady push in one direction, so phone
 *     wobble in the mount is ignored.
 *  5. Each result carries an honest ± error estimate.
 * Without usable motion data the speed between GPS points is interpolated linearly (still never snapped).
 */
import type { RunImu, RunResult, TestDefinition } from '../types';
import { kmhToMs, msToKmh } from './units';
import { DISTANCE_SPLITS, MILE, SPEED_SPLIT_KMH, type PerfSample } from './performance';
import type { ImuPoint, V3 } from './fusion';

const G = 9.80665;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);

export interface ProfilePoint { t: number; v: number }

/** Forward axis from the launch itself: a car accelerates straight ahead, so the strong push points forward. */
export function forwardFromLaunch(imu: ImuPoint[], fromT: number, toT: number): V3 | null {
  const pts = imu.filter((p) => p.t >= fromT && p.t <= toT && p.mag > 0.12 * G);
  if (pts.length < 10) return null;
  const sum: V3 = [0, 0, 0];
  const unit: V3 = [0, 0, 0];
  for (const p of pts) {
    for (let i = 0; i < 3; i++) { sum[i] += p.h[i]; unit[i] += p.h[i] / p.mag; }
  }
  const consistency = norm(unit) / pts.length; // 1 = every sample points the same way
  if (consistency < 0.85) return null;
  const n = norm(sum);
  return n > 0 ? [sum[0] / n, sum[1] / n, sum[2] / n] : null;
}

/**
 * Launch onset: the start of the first steady push (>= 150 ms, consistent direction) near the GPS launch,
 * walked back to the last quiet moment. Returns the time the launch threshold speed was reached.
 */
export function launchStart(gpsStartT: number, thresholdMs: number, imu: ImuPoint[], forward: V3 | null): { t: number; onset: number } | null {
  const win = imu.filter((p) => p.t >= gpsStartT - 2500 && p.t <= gpsStartT + 1500);
  if (win.length < 20) return null;
  // Forward acceleration if the axis is known (wobble back and forth cancels out), else the magnitude.
  const acc = (p: ImuPoint) => (forward ? dot(p.h, forward) : p.mag);
  const sm = win.map((p, i) => {
    let s = 0, n = 0;
    for (let j = i; j >= 0 && win[i].t - win[j].t <= 60; j--) { s += acc(win[j]); n++; }
    return { t: p.t, a: s / n };
  });
  const ON = 0.1 * G, QUIET = 0.05 * G;
  let push = -1;
  for (let i = 0; i < sm.length; i++) {
    if (sm[i].t < gpsStartT - 1500 || sm[i].t > gpsStartT + 1200 || sm[i].a < ON) continue;
    let j = i;
    while (j < sm.length && sm[j].a >= ON * 0.7) j++;
    if (sm[Math.min(j, sm.length) - 1].t - sm[i].t < 150) continue;
    // Direction must be steady through the push (a wobbling phone swings around).
    const seg = win.slice(i, j).filter((p) => p.mag > 0.05 * G);
    const u: V3 = [0, 0, 0];
    seg.forEach((p) => { for (let k = 0; k < 3; k++) u[k] += p.h[k] / p.mag; });
    if (seg.length < 5 || norm(u) / seg.length < 0.8) continue;
    push = i;
    break;
  }
  if (push < 0) return null;
  let on = push;
  while (on > 0 && sm[on - 1].a > QUIET && sm[push].t - sm[on - 1].t < 400) on--;
  const before = sm.filter((p) => p.t < sm[on].t && p.t >= sm[on].t - 400);
  if (before.length < 5 || before.some((p) => Math.abs(p.a) > ON)) return null; // must start from rest
  let v = 0;
  for (let i = Math.max(1, on); i < win.length; i++) { // include the step into the push
    const dt = (win[i].t - win[i - 1].t) / 1000;
    const prev = v;
    v += Math.max(0, (acc(win[i]) + acc(win[i - 1])) / 2) * dt;
    if (v >= thresholdMs) {
      const t = win[i - 1].t + ((thresholdMs - prev) / (v - prev || 1)) * (win[i].t - win[i - 1].t);
      return Math.abs(t - gpsStartT) <= 1500 ? { t, onset: win[on].t } : null;
    }
  }
  return null;
}

/**
 * Speed profile over the GPS samples: between each pair of fixes, integrate forward acceleration from the
 * first speed and spread the mismatch with the second speed linearly across the interval.
 * Intervals without enough motion data are linear. Before `restUntil` the car is held at 0.
 */
export function speedProfile(gps: PerfSample[], imu: ImuPoint[], forward: V3 | null, restUntil: number | null): { pts: ProfilePoint[]; fusedIntervals: number; intervals: number } {
  const out: ProfilePoint[] = [];
  let fused = 0;
  for (let k = 1; k < gps.length; k++) {
    const a = gps[k - 1], b = gps[k];
    if (b.t <= a.t) continue;
    out.push({ t: a.t, v: a.speed });
    const inner = forward ? imu.filter((p) => p.t > a.t && p.t < b.t) : [];
    const span = (b.t - a.t);
    if (forward && inner.length >= Math.max(8, span / 1000 * 15) && span <= 2500) {
      fused++;
      let v = a.speed, last = a.t;
      const raw: ProfilePoint[] = [];
      for (const p of inner) {
        v += dot(p.h, forward) * ((p.t - last) / 1000);
        last = p.t;
        raw.push({ t: p.t, v });
      }
      v += dot(inner[inner.length - 1].h, forward) * ((b.t - last) / 1000);
      const err = b.speed - v;
      for (const p of raw) out.push({ t: p.t, v: Math.max(0, p.v + err * ((p.t - a.t) / span)) });
    } else {
      // Linear, sampled so crossings can still be found between the points.
      for (let s = 1; s < 20; s++) out.push({ t: a.t + (span * s) / 20, v: a.speed + ((b.speed - a.speed) * s) / 20 });
    }
  }
  if (gps.length) out.push({ t: gps[gps.length - 1].t, v: gps[gps.length - 1].speed });
  if (restUntil != null) for (const p of out) if (p.t <= restUntil) p.v = 0;
  return { pts: out, fusedIntervals: fused, intervals: Math.max(0, gps.length - 1) };
}

/** First upward crossing of `level` at or after `from`. */
export function crossUp(pts: ProfilePoint[], level: number, from: number): number | null {
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t < from) continue;
    const a = pts[i - 1], b = pts[i];
    if (a.v < level && b.v >= level) return a.t + ((level - a.v) / (b.v - a.v || 1)) * (b.t - a.t);
  }
  return null;
}

/** Time when `target` metres were covered after `from` (trapezoidal distance). Also returns speed there. */
function crossDistance(pts: ProfilePoint[], from: number, target: number): { t: number; v: number } | null {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (b.t <= from) continue;
    const ta = Math.max(a.t, from);
    const va = a.v + ((b.v - a.v) * (ta - a.t)) / (b.t - a.t || 1);
    const seg = ((va + b.v) / 2) * ((b.t - ta) / 1000);
    if (d + seg >= target) {
      // Solve within the segment assuming linear speed.
      const need = target - d, T = (b.t - ta) / 1000, acc = (b.v - va) / (T || 1);
      let x: number;
      if (Math.abs(acc) < 1e-6) x = need / Math.max(va, 1e-6);
      else { const disc = va * va + 2 * acc * need; x = disc > 0 ? (-va + Math.sqrt(disc)) / acc : T; }
      x = Math.min(T, Math.max(0, x));
      return { t: ta + x * 1000, v: va + acc * x };
    }
    d += seg;
  }
  return null;
}

/** Typical GPS spacing in the run (s). */
function medianGap(gps: PerfSample[]): number {
  const g = gps.slice(1).map((s, i) => (s.t - gps[i].t) / 1000).filter((x) => x > 0).sort((a, b) => a - b);
  return g.length ? g[Math.floor(g.length / 2)] : 1;
}

/**
 * Re-time a completed GPS run with the advanced method. `gps` are the run's validated samples (with pre-roll),
 * `imu` the motion samples around it. Returns the input untouched if the run is not completed.
 */
export function retimeRun(r: RunResult, gps: PerfSample[], def: TestDefinition, launchKmh: number, imu: ImuPoint[], engineForward: V3 | null): { result: RunResult; forward: V3 | null } {
  if (!r.completed || r.startT == null || r.endT == null || gps.length < 2) return { result: r, forward: engineForward };
  const standing = def.kind === 'distance' || (def.fromKmh ?? 0) <= 0;
  const gap = medianGap(gps);

  // Forward axis: learned while driving, or from this launch.
  let forward = engineForward;
  if (!forward && standing) {
    // Wide window first; if wobble before the launch spoils it, use just the launch itself.
    forward = forwardFromLaunch(imu, r.startT - 1500, r.startT + 2500) ?? forwardFromLaunch(imu, r.startT - 300, r.startT + 2500);
  }

  // Start
  let startT = r.startT, onset: number | null = null, startErr: number;
  if (standing) {
    const ls = launchStart(r.startT, kmhToMs(launchKmh), imu, forward);
    if (ls) { startT = ls.t; onset = ls.onset; startErr = 0.03; } else startErr = 0.35 * gap; // launch could be anywhere in the first gap
  } else startErr = 0.1 * gap;

  const { pts, fusedIntervals, intervals } = speedProfile(gps, imu, forward, onset);
  const fusedShare = intervals ? fusedIntervals / intervals : 0;
  if (!standing) {
    const c = crossUp(pts, kmhToMs(def.fromKmh ?? 0), r.startT - gap * 1000 - 1);
    if (c != null) { startT = c; startErr = fusedShare > 0.5 ? 0.04 : 0.1 * gap; }
  }

  let endT: number | null = null, endErr = 0.15 * gap, trap = r.trapSpeedKmh;
  const splits: RunResult['splits'] = [];
  if (def.kind === 'speed') {
    const toKmh = def.toKmh ?? 100;
    endT = crossUp(pts, kmhToMs(toKmh), startT);
    if (standing) {
      for (const kmh of SPEED_SPLIT_KMH) {
        if (kmh >= toKmh) break;
        const t = crossUp(pts, kmhToMs(kmh), startT);
        if (t != null) splits.push({ label: `0–${kmh}`, elapsedS: (t - startT) / 1000, estimated: fusedShare < 0.5 });
      }
    }
  } else {
    const target = def.distanceM ?? MILE / 4;
    const fin = crossDistance(pts, startT, target);
    if (fin) { endT = fin.t; trap = msToKmh(fin.v); }
    for (const s of DISTANCE_SPLITS) {
      if (s.m >= target) break;
      const c = crossDistance(pts, startT, s.m);
      if (c) splits.push({ label: s.label, elapsedS: (c.t - startT) / 1000, estimated: fusedShare < 0.5 });
    }
  }
  if (endT == null || !(endT > startT)) return { result: r, forward };
  if (fusedShare >= 0.5) endErr = 0.04;
  // GPS timestamp jitter on top.
  const uncertaintyS = Math.max(0.03, Math.round(Math.sqrt(startErr ** 2 + endErr ** 2 + 0.02 ** 2) * 100) / 100);
  const elapsedS = (endT - startT) / 1000;
  return {
    forward,
    result: {
      ...r,
      elapsedS,
      startT,
      endT,
      startEstimated: onset == null && standing,
      endEstimated: fusedShare < 0.5,
      trapSpeedKmh: def.kind === 'distance' ? trap : r.trapSpeedKmh,
      endSpeedKmh: def.kind === 'distance' ? trap : r.endSpeedKmh,
      avgAccelMs2: def.kind === 'speed' && elapsedS > 0 ? (kmhToMs(def.toKmh ?? 100) - (standing ? 0 : kmhToMs(def.fromKmh ?? 0))) / elapsedS : r.avgAccelMs2,
      splits: splits.length ? splits : r.splits,
      fusion: {
        startShiftS: (startT - r.startT) / 1000,
        endShiftS: (endT - r.endT) / 1000,
        gpsElapsedS: r.elapsedS,
        mode: fusedShare >= 0.5 ? 'fused' : 'interpolated',
      },
      uncertaintyS,
    },
  };
}

/** Compact motion data for storage with a run (window around it, values rounded). */
export function packImu(imu: ImuPoint[], forward: V3 | null): RunImu | null {
  if (imu.length < 10) return null;
  const t0 = imu[0].t;
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return {
    t0,
    t: imu.map((p) => Math.round(p.t - t0)),
    hx: imu.map((p) => r3(p.h[0])),
    hy: imu.map((p) => r3(p.h[1])),
    hz: imu.map((p) => r3(p.h[2])),
    forward: forward ? [r3(forward[0]), r3(forward[1]), r3(forward[2])] : null,
  };
}

/** Back to ImuPoints (for re-analysis from a saved run). */
export function unpackImu(m: RunImu): ImuPoint[] {
  return m.t.map((dt, i) => { const h: V3 = [m.hx[i], m.hy[i], m.hz[i]]; return { t: m.t0 + dt, h, mag: norm(h) }; });
}

/** Short note on how a run was timed. */
export function timingNote(r: RunResult): string {
  if (r.fusion?.mode === 'fused') return 'GPS + motion sensors';
  if (r.fusion?.mode === 'interpolated') return 'between GPS points';
  return r.startEstimated || r.endEstimated ? 'includes estimated crossing' : 'sample-based';
}

/** What measured the run, for the share card. Names the motion sensor only when it helped time the run. */
export function timingSource(r: RunResult): string {
  return r.fusion && r.fusion.mode !== 'interpolated' ? 'Phone GPS+IMU Sensor' : 'Phone GPS';
}
