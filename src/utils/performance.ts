import type { QualityGrade, RunQuality, RunResult, SpeedSource, TestDefinition } from '../types';
import { kmhToMs, msToKmh } from './units';

/**
 * GPS performance test engine.
 *
 * Principles:
 *  - Only timestamped, validated GPS samples are used (device speed, or speed derived from positions).
 *  - Missing samples are NEVER filled in. A gap longer than `maxRunGapS` inside a run invalidates that attempt.
 *  - A threshold crossing time is only interpolated between two adjacent valid samples whose spacing is
 *    <= `maxInterpolationGapS`; such values are flagged as estimated. Otherwise the conservative sample
 *    timestamp is used (earlier sample for the start, later sample for the finish) which can only make the
 *    result slower, never faster.
 *  - The smoothed display speed is never used.
 */

export interface PerfSample {
  t: number; // ms
  speed: number; // m/s
  accuracy: number;
  speedSource?: SpeedSource;
  lat?: number;
  lon?: number;
}

export interface AnalyzeOptions {
  launchThresholdKmh: number;
  maxInterpolationGapS: number;
  maxRunGapS: number;
}

export const DEFAULT_ANALYZE_OPTIONS: AnalyzeOptions = {
  launchThresholdKmh: 1.0,
  maxInterpolationGapS: 1.0,
  maxRunGapS: 2.0,
};

export const FT = 0.3048;
export const MILE = 1609.344;

export const BUILT_IN_TESTS: TestDefinition[] = [
  { id: '0-60', name: '0–60 km/h', kind: 'speed', fromKmh: 0, toKmh: 60, builtIn: true },
  { id: '0-100', name: '0–100 km/h', kind: 'speed', fromKmh: 0, toKmh: 100, builtIn: true },
  { id: '0-160', name: '0–160 km/h', kind: 'speed', fromKmh: 0, toKmh: 160, builtIn: true },
  { id: '60-100', name: '60–100 km/h', kind: 'speed', fromKmh: 60, toKmh: 100, builtIn: true },
  { id: '80-120', name: '80–120 km/h', kind: 'speed', fromKmh: 80, toKmh: 120, builtIn: true },
  { id: '100-200', name: '100–200 km/h', kind: 'speed', fromKmh: 100, toKmh: 200, builtIn: true },
  { id: 'eighth', name: '1/8 mile', kind: 'distance', distanceM: MILE / 8, builtIn: true },
  { id: 'quarter', name: '1/4 mile', kind: 'distance', distanceM: MILE / 4, builtIn: true },
];

export const DISTANCE_SPLITS: { label: string; m: number }[] = [
  { label: '60 ft', m: 60 * FT },
  { label: '330 ft', m: 330 * FT },
  { label: '1/8 mile', m: MILE / 8 },
  { label: '1000 ft', m: 1000 * FT },
  { label: '1/4 mile', m: MILE / 4 },
];

export const SPEED_SPLIT_KMH = [30, 50, 60, 80, 100, 120, 140, 160, 180, 200, 250, 300];

interface Crossing {
  t: number; // ms
  estimated: boolean;
  /** Index of the first sample at/after the crossing. */
  idx: number;
  gapS: number;
}

/** Upward crossing of `level` between samples a (below) and b (at/above). */
function speedCrossing(a: PerfSample, b: PerfSample, idxB: number, level: number, opts: AnalyzeOptions, role: 'start' | 'end'): Crossing {
  const gapS = (b.t - a.t) / 1000;
  if (gapS <= opts.maxInterpolationGapS && b.speed !== a.speed) {
    const f = (level - a.speed) / (b.speed - a.speed);
    const clamped = Math.min(1, Math.max(0, f));
    const exact = clamped === 0 || clamped === 1;
    return { t: a.t + clamped * (b.t - a.t), estimated: !exact, idx: idxB, gapS };
  }
  // Conservative: start at earlier sample, finish at later sample.
  return { t: role === 'start' ? a.t : b.t, estimated: false, idx: idxB, gapS };
}

/** Distance (m) travelled between a and b assuming linear speed change (trapezoid). */
function trapezoid(a: PerfSample, b: PerfSample): number {
  return ((a.speed + b.speed) / 2) * ((b.t - a.t) / 1000);
}

/** Time offset (s) within segment a→b at which distance `d` is covered, with linear speed. */
function timeForDistance(a: PerfSample, b: PerfSample, d: number): number {
  const T = (b.t - a.t) / 1000;
  const acc = (b.speed - a.speed) / T;
  if (Math.abs(acc) < 1e-9) return a.speed > 0 ? d / a.speed : T;
  // d = v0 t + 0.5 a t^2
  const disc = a.speed * a.speed + 2 * acc * d;
  if (disc < 0) return T;
  const t = (-a.speed + Math.sqrt(disc)) / acc;
  return Math.min(T, Math.max(0, t));
}

function emptyQuality(): RunQuality {
  return { grade: 'invalid', score: 0, issues: [], avgAccuracy: 0, worstAccuracy: 0, avgIntervalS: 0, maxGapS: 0, sampleCount: 0, derivedSpeedSamples: 0 };
}

export function assessQuality(window: PerfSample[], startEstimated: boolean, endEstimated: boolean, opts: AnalyzeOptions): RunQuality {
  const q = emptyQuality();
  q.sampleCount = window.length;
  if (!window.length) return q;
  let accSum = 0;
  let gapSum = 0;
  for (let i = 0; i < window.length; i++) {
    const s = window[i];
    accSum += s.accuracy;
    q.worstAccuracy = Math.max(q.worstAccuracy, s.accuracy);
    if (s.speedSource === 'derived') q.derivedSpeedSamples++;
    if (i > 0) {
      const g = (s.t - window[i - 1].t) / 1000;
      gapSum += g;
      q.maxGapS = Math.max(q.maxGapS, g);
    }
  }
  q.avgAccuracy = accSum / window.length;
  q.avgIntervalS = window.length > 1 ? gapSum / (window.length - 1) : 0;

  let score = 100;
  const issues: string[] = [];
  if (window.length < 5) { score -= 30; issues.push(`Only ${window.length} GPS samples in the run`); }
  if (q.avgIntervalS > 1.1) { score -= 25; issues.push(`Low sample rate (avg ${q.avgIntervalS.toFixed(2)} s between fixes)`); }
  else if (q.avgIntervalS > 0.5) { score -= 10; issues.push(`~1 Hz sample rate limits timing resolution (avg ${q.avgIntervalS.toFixed(2)} s)`); }
  if (q.maxGapS > opts.maxInterpolationGapS) { score -= 20; issues.push(`Gap of ${q.maxGapS.toFixed(2)} s between fixes`); }
  if (q.avgAccuracy > 10) { score -= 15; issues.push(`Average accuracy ${q.avgAccuracy.toFixed(1)} m`); }
  if (q.worstAccuracy > 20) { score -= 10; issues.push(`Worst accuracy ${q.worstAccuracy.toFixed(1)} m`); }
  if (q.derivedSpeedSamples > 0) { score -= 20; issues.push(`${q.derivedSpeedSamples} sample(s) used position-derived speed (device did not report Doppler speed)`); }
  if (startEstimated) { score -= 3; issues.push('Start time interpolated between two valid samples (estimated)'); }
  if (endEstimated) { score -= 3; issues.push('Finish time interpolated between two valid samples (estimated)'); }
  q.score = Math.max(0, Math.min(100, score));
  q.issues = issues;
  q.grade = gradeOf(q.score);
  return q;
}

export function gradeOf(score: number): QualityGrade {
  if (score >= 80) return 'good';
  if (score >= 55) return 'fair';
  return 'poor';
}

function failed(reason: string, window: PerfSample[] = [], opts: AnalyzeOptions = DEFAULT_ANALYZE_OPTIONS): RunResult {
  const peak = window.length ? Math.max(...window.map((s) => s.speed)) : null;
  const q = window.length ? assessQuality(window, false, false, opts) : emptyQuality();
  q.grade = 'invalid';
  return {
    completed: false, elapsedS: null, startSpeedKmh: null, endSpeedKmh: null, distanceM: null, trapSpeedKmh: null,
    peakSpeedKmh: peak == null ? null : msToKmh(peak), avgAccelMs2: null, peakAccelMs2: null,
    startEstimated: false, endEstimated: false, startT: null, endT: null, splits: [], quality: q, failureReason: reason,
  };
}

function peakAccel(window: PerfSample[]): number | null {
  let best: number | null = null;
  for (let i = 1; i < window.length; i++) {
    const dt = (window[i].t - window[i - 1].t) / 1000;
    if (dt < 0.05) continue;
    const a = (window[i].speed - window[i - 1].speed) / dt;
    if (best == null || a > best) best = a;
  }
  return best;
}

function sanitize(samples: PerfSample[]): PerfSample[] {
  const out: PerfSample[] = [];
  for (const s of samples) {
    if (!Number.isFinite(s.t) || !Number.isFinite(s.speed) || s.speed < 0) continue;
    if (out.length && s.t <= out[out.length - 1].t) continue;
    out.push(s);
  }
  return out;
}

/**
 * Find a launch from standstill. Returns index of the last stationary sample before the
 * first moving sample of the most recent launch that precedes `beforeIdx`.
 */
function findLaunch(s: PerfSample[], from: number, thresholdMs: number): number {
  for (let i = from + 1; i < s.length; i++) {
    if (s[i - 1].speed <= thresholdMs && s[i].speed > thresholdMs) return i - 1;
  }
  return -1;
}

/** Analyse a speed-interval test (e.g. 0–100 km/h or 80–120 km/h). */
function analyzeSpeed(s: PerfSample[], def: TestDefinition, opts: AnalyzeOptions): RunResult {
  const fromKmh = def.fromKmh ?? 0;
  const toKmh = def.toKmh ?? 100;
  if (toKmh <= fromKmh) return failed('Target speed must be higher than start speed');
  const standing = fromKmh <= 0;
  const startLevel = standing ? kmhToMs(opts.launchThresholdKmh) : kmhToMs(fromKmh);
  const endLevel = kmhToMs(toKmh);

  let searchFrom = 0;
  let lastFailure = standing ? 'No launch from standstill detected' : `Speed never crossed ${fromKmh} km/h from below`;
  while (searchFrom < s.length - 1) {
    let startA = -1;
    if (standing) {
      startA = findLaunch(s, searchFrom, startLevel);
    } else {
      for (let i = searchFrom + 1; i < s.length; i++) {
        if (s[i - 1].speed < startLevel && s[i].speed >= startLevel) { startA = i - 1; break; }
      }
    }
    if (startA < 0) break;
    const start = speedCrossing(s[startA], s[startA + 1], startA + 1, startLevel, opts, 'start');

    // Walk forward until target reached, run aborted, or a gap invalidates it.
    let end: Crossing | null = null;
    let abortAt = -1;
    for (let k = startA + 1; k < s.length; k++) {
      const gap = (s[k].t - s[k - 1].t) / 1000;
      if (gap > opts.maxRunGapS) { lastFailure = `GPS gap of ${gap.toFixed(1)} s during run`; abortAt = k - 1; break; }
      const dropped = standing ? s[k].speed <= startLevel : s[k].speed < startLevel;
      if (dropped && k > startA + 1) { lastFailure = 'Speed dropped back below the start speed before reaching the target'; abortAt = k - 1; break; }
      if (s[k].speed >= endLevel) {
        end = speedCrossing(s[k - 1], s[k], k, endLevel, opts, 'end');
        if (s[k - 1].speed >= endLevel) end = { t: s[k].t, estimated: false, idx: k, gapS: gap };
        break;
      }
    }
    if (!end) {
      if (abortAt < 0) { lastFailure = `Target ${toKmh} km/h not reached`; break; }
      searchFrom = Math.max(abortAt, startA + 1);
      continue;
    }

    const elapsedS = (end.t - start.t) / 1000;
    const window = s.slice(startA, end.idx + 1);
    // Distance by trapezoidal integration of speed, clipped at the interpolated boundaries.
    const distanceM = integrateDistance(s, start.t, end.t, startA, end.idx);
    const splits: RunResult['splits'] = [];
    if (standing) {
      for (const kmh of SPEED_SPLIT_KMH) {
        if (kmh >= toKmh) break;
        const lvl = kmhToMs(kmh);
        for (let k = startA + 1; k <= end.idx; k++) {
          if (s[k].speed >= lvl) {
            const c = s[k - 1].speed < lvl ? speedCrossing(s[k - 1], s[k], k, lvl, opts, 'end') : { t: s[k].t, estimated: false, idx: k, gapS: 0 };
            splits.push({ label: `0–${kmh}`, elapsedS: (c.t - start.t) / 1000, estimated: c.estimated });
            break;
          }
        }
      }
    }
    const quality = assessQuality(window, start.estimated, end.estimated, opts);
    return {
      completed: true,
      elapsedS,
      startSpeedKmh: standing ? 0 : fromKmh,
      endSpeedKmh: toKmh,
      distanceM,
      trapSpeedKmh: toKmh,
      peakSpeedKmh: msToKmh(Math.max(...window.map((w) => w.speed))),
      avgAccelMs2: elapsedS > 0 ? (endLevel - (standing ? 0 : startLevel)) / elapsedS : null,
      peakAccelMs2: peakAccel(window),
      startEstimated: start.estimated,
      endEstimated: end.estimated,
      startT: start.t,
      endT: end.t,
      splits,
      quality,
    };
  }
  return failed(lastFailure, s, opts);
}

/** Speed at time t (ms) by linear interpolation between samples i-1 and i. */
function speedAt(a: PerfSample, b: PerfSample, t: number): number {
  if (b.t === a.t) return b.speed;
  const f = (t - a.t) / (b.t - a.t);
  return a.speed + f * (b.speed - a.speed);
}

function integrateDistance(s: PerfSample[], t0: number, t1: number, fromIdx: number, toIdx: number): number {
  let d = 0;
  for (let k = fromIdx + 1; k <= toIdx; k++) {
    const a = s[k - 1];
    const b = s[k];
    const ta = Math.max(a.t, t0);
    const tb = Math.min(b.t, t1);
    if (tb <= ta) continue;
    const va = speedAt(a, b, ta);
    const vb = speedAt(a, b, tb);
    d += ((va + vb) / 2) * ((tb - ta) / 1000);
  }
  return d;
}

/** Analyse a distance test from standstill (1/8 mile, 1/4 mile, custom). */
function analyzeDistance(s: PerfSample[], def: TestDefinition, opts: AnalyzeOptions): RunResult {
  const target = def.distanceM ?? MILE / 4;
  const startLevel = kmhToMs(opts.launchThresholdKmh);
  let searchFrom = 0;
  let lastFailure = 'No launch from standstill detected';
  while (searchFrom < s.length - 1) {
    const startA = findLaunch(s, searchFrom, startLevel);
    if (startA < 0) break;
    const start = speedCrossing(s[startA], s[startA + 1], startA + 1, startLevel, opts, 'start');
    // Distance accumulated from the start crossing.
    let cum = integrateDistance(s, start.t, s[startA + 1].t, startA, startA + 1);
    const splits: RunResult['splits'] = [];
    let splitIdx = 0;
    let endT: number | null = null;
    let endEstimated = false;
    let endIdx = -1;
    let trap = 0;
    let abortAt = -1;
    for (let k = startA + 2; k < s.length; k++) {
      const a = s[k - 1];
      const b = s[k];
      const gap = (b.t - a.t) / 1000;
      if (gap > opts.maxRunGapS) { lastFailure = `GPS gap of ${gap.toFixed(1)} s during run`; abortAt = k - 1; break; }
      if (b.speed <= startLevel && a.speed <= startLevel) { lastFailure = 'Vehicle stopped before reaching the distance'; abortAt = k - 1; break; }
      const seg = trapezoid(a, b);
      // Record splits / finish crossed in this segment.
      const crossAt = (dTarget: number) => {
        const need = dTarget - cum;
        if (gap <= opts.maxInterpolationGapS) {
          const tOff = timeForDistance(a, b, need);
          return { t: a.t + tOff * 1000, estimated: true, v: speedAt(a, b, a.t + tOff * 1000) };
        }
        return { t: b.t, estimated: false, v: b.speed };
      };
      while (splitIdx < DISTANCE_SPLITS.length && DISTANCE_SPLITS[splitIdx].m < target && cum + seg >= DISTANCE_SPLITS[splitIdx].m) {
        const c = crossAt(DISTANCE_SPLITS[splitIdx].m);
        splits.push({ label: DISTANCE_SPLITS[splitIdx].label, elapsedS: (c.t - start.t) / 1000, estimated: c.estimated });
        splitIdx++;
      }
      if (cum + seg >= target) {
        const c = crossAt(target);
        endT = c.t;
        endEstimated = c.estimated;
        trap = c.v;
        endIdx = k;
        break;
      }
      cum += seg;
    }
    if (endT == null) {
      if (abortAt < 0) { lastFailure = `Distance ${target.toFixed(0)} m not reached`; break; }
      searchFrom = Math.max(abortAt, startA + 1);
      continue;
    }
    const window = s.slice(startA, endIdx + 1);
    const elapsedS = (endT - start.t) / 1000;
    const quality = assessQuality(window, start.estimated, endEstimated, opts);
    return {
      completed: true,
      elapsedS,
      startSpeedKmh: 0,
      endSpeedKmh: msToKmh(trap),
      distanceM: target,
      trapSpeedKmh: msToKmh(trap),
      peakSpeedKmh: msToKmh(Math.max(...window.map((w) => w.speed))),
      avgAccelMs2: elapsedS > 0 ? trap / elapsedS : null,
      peakAccelMs2: peakAccel(window),
      startEstimated: start.estimated,
      endEstimated,
      startT: start.t,
      endT,
      splits,
      quality,
    };
  }
  return failed(lastFailure, s, opts);
}

export function analyzeRun(samples: PerfSample[], def: TestDefinition, opts: Partial<AnalyzeOptions> = {}): RunResult {
  const o = { ...DEFAULT_ANALYZE_OPTIONS, ...opts };
  const s = sanitize(samples);
  if (s.length < 2) return failed('Not enough GPS samples', s, o);
  return def.kind === 'distance' ? analyzeDistance(s, def, o) : analyzeSpeed(s, def, o);
}

/** Summary of a manually timed segment that did not complete the selected test. */
export function manualSegmentSummary(samples: PerfSample[], opts: Partial<AnalyzeOptions> = {}): RunResult {
  const o = { ...DEFAULT_ANALYZE_OPTIONS, ...opts };
  const s = sanitize(samples);
  if (s.length < 2) return failed('Not enough GPS samples', s, o);
  const r = failed('Selected test was not completed in the manually timed window', s, o);
  r.elapsedS = (s[s.length - 1].t - s[0].t) / 1000;
  r.startSpeedKmh = msToKmh(s[0].speed);
  r.endSpeedKmh = msToKmh(s[s.length - 1].speed);
  r.distanceM = integrateDistance(s, s[0].t, s[s.length - 1].t, 0, s.length - 1);
  r.startT = s[0].t;
  r.endT = s[s.length - 1].t;
  return r;
}

export type DetectorState = 'waiting' | 'ready' | 'running' | 'completed';

export interface DetectorStatus {
  state: DetectorState;
  message: string;
  result: RunResult | null;
  elapsedS: number;
}

/**
 * Live automatic test detection. Feed validated samples; the detector arms itself when the
 * start condition is satisfied (standstill, or below the start speed for rolling tests),
 * then analyses the buffered real samples until the test completes.
 */
export class RunDetector {
  private buffer: PerfSample[] = [];
  private def: TestDefinition;
  private opts: AnalyzeOptions;
  private runStartT: number | null = null;
  status: DetectorStatus = { state: 'waiting', message: 'Waiting for GPS', result: null, elapsedS: 0 };

  constructor(def: TestDefinition, opts: Partial<AnalyzeOptions> = {}) {
    this.def = def;
    this.opts = { ...DEFAULT_ANALYZE_OPTIONS, ...opts };
  }

  get samples(): PerfSample[] {
    return this.buffer;
  }

  push(s: PerfSample): DetectorStatus {
    if (this.status.state === 'completed') return this.status;
    const prev = this.buffer[this.buffer.length - 1];
    if (prev && (s.t - prev.t) / 1000 > this.opts.maxRunGapS && this.status.state === 'running') {
      // Signal lost during a run: discard the attempt.
      this.buffer = [];
      this.runStartT = null;
    }
    this.buffer.push(s);
    const standing = this.def.kind === 'distance' || (this.def.fromKmh ?? 0) <= 0;
    const startLevel = standing ? kmhToMs(this.opts.launchThresholdKmh) : kmhToMs(this.def.fromKmh ?? 0);

    const belowStart = standing ? s.speed <= startLevel : s.speed < startLevel;
    if (belowStart) {
      // Armed. Keep only a short pre-roll so the launch crossing can be found.
      this.runStartT = null;
      if (this.buffer.length > 3) this.buffer = this.buffer.slice(-3);
      this.status = {
        state: 'ready',
        message: standing ? 'Ready — launch when safe' : `Ready — accelerate through ${this.def.fromKmh} km/h`,
        result: null,
        elapsedS: 0,
      };
      return this.status;
    }

    if (this.status.state === 'waiting') {
      this.buffer = [s];
      this.status = {
        ...this.status,
        message: standing ? 'Come to a complete stop to arm' : `Slow below ${this.def.fromKmh} km/h to arm`,
      };
      return this.status;
    }

    if (this.runStartT == null) this.runStartT = s.t;
    const r = analyzeRun(this.buffer, this.def, this.opts);
    if (r.completed) {
      this.status = { state: 'completed', message: 'Run complete', result: r, elapsedS: r.elapsedS ?? 0 };
      return this.status;
    }
    const elapsed = (s.t - this.buffer[0].t) / 1000;
    if (elapsed > 120) {
      this.buffer = [];
      this.status = { state: 'waiting', message: 'Run timed out — slow down to re-arm', result: null, elapsedS: 0 };
      return this.status;
    }
    this.status = { state: 'running', message: 'Running…', result: null, elapsedS: elapsed };
    return this.status;
  }
}
