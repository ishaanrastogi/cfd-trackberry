/**
 * Data behind the run / lap report: speed, height and acceleration over time, distance, slope and split times.
 * Everything comes from the recorded samples, so runs and laps saved before this existed get a report too
 * (without height, which older recordings didn't keep).
 */
import type { PerformanceRun, RunSample, TrackPoint } from '../types';
import { crossUp, speedProfile, unpackImu } from './fusedRun';
import { haversine } from './geo';
import { G } from './gforce';
import { gAround, speedInterpolator, type GPoint } from './trackTelemetry';
import { kmhToMs } from './units';

export interface TracePoint {
  /** Seconds from the start. */
  x: number;
  speed: number; // m/s
  /** Metres above the start (null without height data). */
  height: number | null;
  /** Forward acceleration in g. */
  accel: number | null;
}
export interface Split { label: string; timeS: number; total?: boolean; /** Against the personal best: + slower, − faster. */ deltaS?: number }
export interface SplitGroup { title: string; items: Split[] }
export interface DriveReport {
  trace: TracePoint[];
  durationS: number;
  distanceM: number;
  hasHeight: boolean;
  /** The phone sent a height, but kept repeating the same one, so it says nothing about the road. */
  heightStuck: boolean;
  /** Net rise over distance, in percent. Null when it wasn't measured. */
  slopePct: number | null;
  /** Highest minus lowest point (m). */
  heightRangeM: number | null;
  splits: SplitGroup[];
}

/** Lightly smoothed height at time t. Null when most samples have no altitude. */
export function heightAt(samples: { t: number; altitude?: number | null }[]): ((t: number) => number) | null {
  const pts = samples.filter((s): s is { t: number; altitude: number } => typeof s.altitude === 'number' && Number.isFinite(s.altitude));
  if (pts.length < 3 || pts.length < samples.length * 0.6) return null;
  const sm = pts.map((p, i) => {
    const w = pts.slice(Math.max(0, i - 1), i + 2);
    return { t: p.t, speed: w.reduce((a, q) => a + q.altitude, 0) / w.length };
  });
  const at = speedInterpolator(sm);
  return (t) => at(t) ?? (t < sm[0].t ? sm[0].speed : sm[sm.length - 1].speed);
}

/**
 * True when the phone repeated one height for more than half of t0–t1. Some phones keep sending the last height
 * they had while position and speed go on updating. A real reading always moves a little, even on a flat road.
 */
export function heightStuck(samples: { t: number; altitude?: number | null }[], t0: number, t1: number): boolean {
  let longest = 0, since: number | null = null, last: number | null = null;
  for (const s of samples) {
    if (typeof s.altitude !== 'number' || !Number.isFinite(s.altitude)) continue;
    if (since == null || s.altitude !== last) { since = s.t; last = s.altitude; }
    longest = Math.max(longest, Math.min(s.t, t1) - Math.max(since, t0));
  }
  return longest > (t1 - t0) / 2;
}

/** Acceleration (g) between GPS points, interpolated between the segment midpoints. */
function gpsAccelAt(samples: { t: number; speed: number }[]): (t: number) => number | null {
  const mids: { t: number; speed: number }[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i], dt = (b.t - a.t) / 1000;
    if (dt >= 0.05 && dt <= 3) mids.push({ t: (a.t + b.t) / 2, speed: (b.speed - a.speed) / dt / G });
  }
  if (!mids.length) return () => null;
  const at = speedInterpolator(mids);
  return (t) => at(t) ?? (t < mids[0].t ? mids[0].speed : mids[mids.length - 1].speed);
}

function buildTrace(t0: number, t1: number, n: number, speed: (t: number) => number | null, height: ((t: number) => number) | null, accel: (t: number) => number | null) {
  const h0 = height?.(t0) ?? 0;
  const trace: TracePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const v = speed(t);
    if (v != null) trace.push({ x: (t - t0) / 1000, speed: v, height: height ? height(t) - h0 : null, accel: accel(t) });
  }
  return trace;
}

function heightStats(trace: TracePoint[], height: ((t: number) => number) | null, t0: number, t1: number, distanceM: number) {
  if (!height) return { hasHeight: false, slopePct: null, heightRangeM: null };
  const hs = trace.map((p) => p.height ?? 0);
  return {
    hasHeight: true,
    slopePct: distanceM > 5 ? ((height(t1) - height(t0)) / distanceM) * 100 : null,
    heightRangeM: Math.max(...hs) - Math.min(...hs),
  };
}

// ---------------- Performance runs ----------------

/** Report for a test run. Null when it has no usable start, finish or samples. */
export function runReport(run: PerformanceRun, samples: RunSample[]): DriveReport | null {
  const r = run.result, def = run.definition;
  if (r.startT == null || r.endT == null || r.endT <= r.startT || samples.length < 2) return null;
  const t0 = r.startT, t1 = r.endT;
  const standing = def.kind === 'distance' || (def.fromKmh ?? 0) <= 0;
  // The same speed curve the timing used, so the splits agree with the result.
  const imu = run.imu ? unpackImu(run.imu) : [];
  const { pts, fusedIntervals, intervals } = speedProfile(samples, imu, run.imu?.forward ?? null, standing && r.fusion?.startShiftS != null ? t0 : null);
  const speed = speedInterpolator(pts.map((p) => ({ t: p.t, speed: p.v })));
  const fused = intervals > 0 && fusedIntervals / intervals >= 0.5;
  const accel = fused
    ? (t: number) => {
      const a = Math.max(t - 200, pts[0].t), b = Math.min(t + 200, pts[pts.length - 1].t);
      const va = speed(a), vb = speed(b);
      return va == null || vb == null || b <= a ? null : (vb - va) / ((b - a) / 1000) / G;
    }
    : gpsAccelAt(samples);
  const stuck = heightStuck(samples, t0, t1);
  const height = stuck ? null : heightAt(samples);
  const trace = buildTrace(t0, t1, 160, speed, height, accel);
  if (trace.length < 2) return null;
  let integrated = 0;
  for (let i = 1; i < trace.length; i++) integrated += ((trace[i].speed + trace[i - 1].speed) / 2) * (trace[i].x - trace[i - 1].x);
  const distanceM = r.distanceM ?? integrated;
  const durationS = r.elapsedS ?? (t1 - t0) / 1000;

  const splits: SplitGroup[] = [];
  if (r.completed) {
    const speedSplits = (from: number, to: number, step: number): Split[] => {
      const out: Split[] = [];
      let prev = 0;
      for (let k = from + step; k < to - 1e-6; k += step) {
        const label = `${from}–${k}`;
        // Times already saved with the run win, so a split never reads differently in two places.
        const saved = r.splits.find((s) => s.label === label)?.elapsedS;
        const t = saved ?? (() => { const c = crossUp(pts, kmhToMs(k), t0); return c == null ? null : (c - t0) / 1000; })();
        if (t == null || t > durationS) break;
        prev = Math.max(prev, t);
        out.push({ label, timeS: prev });
      }
      return out;
    };
    if (def.kind === 'speed') {
      const from = def.fromKmh ?? 0, to = def.toKmh ?? 100;
      const step = to - from <= 20 ? 5 : to - from <= 200 ? 10 : 20;
      splits.push({ title: 'Split times (km/h)', items: [...speedSplits(from, to, step), { label: `${from}–${to}`, timeS: durationS, total: true }] });
    } else {
      splits.push({ title: 'Split times', items: [...r.splits.map((s) => ({ label: s.label, timeS: s.elapsedS })), { label: run.testName, timeS: durationS, total: true }] });
      const sp = speedSplits(0, r.trapSpeedKmh ?? 0, 20);
      if (sp.length) splits.push({ title: 'Speed reached (km/h)', items: sp });
    }
  }
  return { trace, durationS, distanceM, heightStuck: stuck, ...heightStats(trace, height, t0, t1, distanceM), splits };
}

/** Add the gap to another run of the same test (the personal best) to every split both have. */
export function withDeltas(rep: DriveReport, ref: DriveReport | null): DriveReport {
  if (!ref) return rep;
  const times = new Map(ref.splits.flatMap((g) => g.items.map((s) => [`${g.title}|${s.label}`, s.timeS] as const)));
  return {
    ...rep,
    splits: rep.splits.map((g) => ({ ...g, items: g.items.map((s) => { const t = times.get(`${g.title}|${s.label}`); return t == null ? s : { ...s, deltaS: s.timeS - t }; }) })),
  };
}

// ---------------- Track laps ----------------

interface LapSpan { startT: number; endT: number }
export interface LapPath { t: number; /** Metres from the start line. */ d: number }

/** Distance along one lap, cut exactly at the lap's start and end. Null when the GPS line doesn't cover the lap. */
export function lapPath(points: TrackPoint[], lap: LapSpan): LapPath[] | null {
  let i = points.findIndex((p) => p.t > lap.startT);
  if (i < 1) return null;
  const at = (k: number, t: number) => {
    const a = points[k - 1], b = points[k], f = (t - a.t) / (b.t - a.t);
    return { t, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
  };
  let prev = at(i, lap.startT);
  let d = 0;
  const out: LapPath[] = [{ t: prev.t, d }];
  for (; i < points.length; i++) {
    const p = points[i].t >= lap.endT ? at(i, lap.endT) : points[i];
    d += haversine(prev.lat, prev.lon, p.lat, p.lon);
    out.push({ t: p.t, d });
    prev = p;
    if (points[i].t >= lap.endT) return out;
  }
  return null;
}

/** Length of a lap in metres, or null when it can't be measured. */
export function lapLength(points: TrackPoint[], lap: LapSpan): number | null {
  const path = lapPath(points, lap);
  return path ? path[path.length - 1].d : null;
}

function timeAtDistance(path: LapPath[], d: number): number {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (b.d >= d) return (a.t + (b.d > a.d ? (d - a.d) / (b.d - a.d) : 0) * (b.t - a.t) - path[0].t) / 1000;
  }
  return (path[path.length - 1].t - path[0].t) / 1000;
}

const SPLIT_STEPS_M = [25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/**
 * Report for one lap. `g` is the session's G series. `ref` is the personal-best lap: its splits are read at the
 * same share of the lap, so small GPS differences in measured length don't shift the comparison.
 */
export function lapReport(points: TrackPoint[], lap: LapSpan & { timeS: number }, g: GPoint[], sprint: boolean, ref: LapPath[] | null = null): DriveReport | null {
  const path = lapPath(points, lap);
  if (!path || path.length < 3) return null;
  const inLap = points.filter((p) => p.t >= lap.startT - 3000 && p.t <= lap.endT + 3000);
  const distanceM = path[path.length - 1].d;
  const stuck = heightStuck(inLap, lap.startT, lap.endT);
  const height = stuck ? null : heightAt(inLap);
  const n = Math.min(400, Math.max(120, Math.round(lap.timeS * 4)));
  // Average over at least one GPS interval on either side so gaps in the series don't break the line.
  const half = Math.max(250, g.length > 1 ? ((g[g.length - 1].t - g[0].t) / (g.length - 1)) * 0.75 : 250);
  const trace = buildTrace(lap.startT, lap.endT, n, speedInterpolator(inLap), height, (t) => gAround(g, t, half)?.lon ?? null);
  if (trace.length < 2) return null;
  const step = SPLIT_STEPS_M.find((s) => distanceM / s <= 10) ?? 10000;
  const refLen = ref ? ref[ref.length - 1].d : 0;
  const items: Split[] = [];
  for (let d = step; d < distanceM - step * 0.1; d += step) {
    const timeS = timeAtDistance(path, d);
    items.push({ label: distanceM >= 2000 ? `${d / 1000} km` : `${d} m`, timeS, ...(ref ? { deltaS: timeS - timeAtDistance(ref, (d / distanceM) * refLen) } : {}) });
  }
  items.push({ label: sprint ? 'Full run' : 'Full lap', timeS: lap.timeS, total: true, ...(ref ? { deltaS: lap.timeS - (ref[ref.length - 1].t - ref[0].t) / 1000 } : {}) });
  return { trace, durationS: lap.timeS, distanceM, heightStuck: stuck, ...heightStats(trace, height, lap.startT, lap.endT, distanceM), splits: [{ title: 'Split times by distance', items }] };
}

/** Axis range with exactly four equal, round steps, so several axes can share the same grid lines. */
export function niceRange(min: number, max: number): { min: number; max: number; step: number } {
  const span = Math.max(max - min, 1e-6);
  let mag = 10 ** Math.floor(Math.log10(span / 4));
  for (;;) {
    for (const m of [1, 2, 2.5, 5]) {
      const step = m * mag;
      const lo = Math.floor(min / step + 1e-9) * step;
      if (lo + 4 * step >= max - 1e-9) return { min: lo, max: lo + 4 * step, step };
    }
    mag *= 10;
  }
}
