/**
 * GPS + IMU sensor fusion with predictive dead reckoning (along the direction of travel).
 *
 * Inputs: phone motion events (~60 Hz, accelerometer with and without gravity) and GPS fixes (~1 Hz).
 *  - Gravity is separated out, leaving the horizontal (road-plane) acceleration in the phone's frame.
 *  - The car's forward axis inside the phone is LEARNED by matching horizontal acceleration to GPS speed
 *    changes, so the phone can sit in any orientation as long as the mount is firm.
 *  - A 2-state Kalman filter (speed, accelerometer bias) predicts speed from forward acceleration between
 *    fixes and is corrected by every GPS speed. Standing still re-zeroes speed and bias.
 *  - Between fixes (and through drops of up to MAX_BRIDGE_S) speed and distance are dead-reckoned.
 * If motion data is missing, inconsistent, or not learned yet, everything falls back to plain GPS.
 *
 * All times are epoch milliseconds.
 */

export type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const G = 9.80665;

export const MAX_BRIDGE_S = 3;
const LOG_S = 200; // keep ~3 min of motion history for post-run refinement

export type FusionState = 'off' | 'gps' | 'learning' | 'fused';

/** One processed motion sample: horizontal acceleration (phone frame, m/s², gravity removed). */
export interface ImuPoint { t: number; h: V3; mag: number }

export interface GpsIn { t: number; speed: number; accuracy?: number }

/** Ring buffer of processed motion samples. */
export class ImuLog {
  private buf: ImuPoint[] = [];
  push(p: ImuPoint) {
    this.buf.push(p);
    const cut = p.t - LOG_S * 1000;
    if (this.buf.length > 64 && this.buf[0].t < cut) {
      let i = 0;
      while (i < this.buf.length && this.buf[i].t < cut) i++;
      this.buf = this.buf.slice(i);
    }
  }
  range(t0: number, t1: number): ImuPoint[] {
    const b = this.buf;
    let lo = 0, hi = b.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].t < t0) lo = m + 1; else hi = m; }
    const out: ImuPoint[] = [];
    for (let i = lo; i < b.length && b[i].t <= t1; i++) out.push(b[i]);
    return out;
  }
  get last(): ImuPoint | undefined { return this.buf[this.buf.length - 1]; }
  get length() { return this.buf.length; }
  clear() { this.buf = []; }
}

/** Separates gravity from linear acceleration. Uses the OS split when available, else a low-pass filter. */
export class GravitySplitter {
  private g: V3 | null = null;
  private age = 0;
  /** True while the car is known to be standing still (from GPS): gravity can be re-learned quickly. */
  still = false;
  /** Returns horizontal acceleration (phone frame) or null while warming up. */
  process(dtS: number, aig: V3 | null, lin: V3 | null): V3 | null {
    if (!aig) return null;
    // Some browsers/devices report "acceleration" with the opposite sign to "accelerationIncludingGravity".
    // Pick whichever combination gives a gravity of ~9.8 m/s²; otherwise ignore the OS split.
    if (lin) {
      const a = norm(sub(aig, lin)), b = norm(add(aig, lin));
      if (Math.abs(b - G) + 0.5 < Math.abs(a - G)) lin = scl(lin, -1);
      else if (Math.abs(a - G) > 2.5) lin = null;
    }
    const gRaw: V3 = lin ? sub(aig, lin) : aig;
    // Without the OS split (phones with no gyro), the mount is fixed so gravity in the phone frame is constant:
    // learn it fast at start-up and when parked, and only very slowly while driving so that long, hard
    // accelerations are not mistaken for gravity.
    this.age += dtS;
    const quiet = this.g ? norm(sub(gRaw, this.g)) < 0.6 : true;
    const tau = lin ? 0.15 : this.age < 2 || (this.still && quiet) ? 0.4 : 30;
    const k = this.g ? 1 - Math.exp(-dtS / tau) : 1;
    this.g = this.g ? add(this.g, scl(sub(gRaw, this.g), k)) : gRaw;
    const gn = norm(this.g);
    if (gn < 7 || gn > 12.5) return null; // not a sane gravity reading
    const up = scl(this.g, 1 / gn);
    const l = lin ?? sub(aig, this.g);
    return sub(l, scl(up, dot(l, up)));
  }
  get up(): V3 | null { const g = this.g; if (!g) return null; const n = norm(g); return n ? scl(g, 1 / n) : null; }
}

/**
 * Learns the forward axis from pairs (mean horizontal accel over a GPS interval, GPS dv/dt).
 * Least squares for a linear map onto one axis: f ∝ Σ dv·h. Confidence from how well the projection explains dv.
 */
export class AxisLearner {
  private m: V3 = [0, 0, 0];
  private pairs: { h: V3; dv: number }[] = [];
  forward: V3 | null = null;
  confidence = 0;
  add(h: V3, dv: number) {
    if (!Number.isFinite(dv) || Math.abs(dv) > 15) return;
    if (Math.abs(dv) < 0.4 && norm(h) < 0.4) return; // nothing to learn from cruising
    this.m = add(this.m, scl(h, dv));
    this.pairs.push({ h, dv });
    if (this.pairs.length > 60) this.pairs.shift();
    this.solve();
  }
  /** A launch from standstill tells us forward directly: the car accelerates straight ahead. */
  seed(h: V3) {
    const n = norm(h);
    if (n < 1) return;
    this.m = add(this.m, scl(h, 3 / n));
    this.solve();
  }
  private solve() {
    const n = norm(this.m);
    if (n < 1e-6) return;
    const f = scl(this.m, 1 / n);
    // Fit quality: correlation between projection and dv, and a scale close to 1.
    const xs = this.pairs.map((p) => dot(p.h, f)), ys = this.pairs.map((p) => p.dv);
    let c = 0;
    if (xs.length >= 3) {
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
      c = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
      const strong = ys.filter((y) => Math.abs(y) >= 0.8).length;
      if (strong < 3) c = Math.min(c, 0.5);
    }
    this.forward = f;
    this.confidence = c;
  }
  reset() { this.m = [0, 0, 0]; this.pairs = []; this.forward = null; this.confidence = 0; }
}

/** 2-state Kalman filter: x = [speed m/s, accel bias m/s²]. */
export class SpeedKalman {
  v = 0; b = 0;
  P: [number, number, number, number] = [25, 0, 0, 1]; // [p00,p01,p10,p11]
  constructor(private qa = 0.6, private qb = 0.02) {}
  predict(a: number, dt: number) {
    if (!(dt > 0) || dt > 0.5) return;
    this.v = Math.max(0, this.v + (a - this.b) * dt);
    const [p00, p01, p10, p11] = this.P;
    // F = [[1,-dt],[0,1]]
    const n00 = p00 - dt * (p10 + p01) + dt * dt * p11 + this.qa * this.qa * dt;
    const n01 = p01 - dt * p11;
    const n10 = p10 - dt * p11;
    const n11 = p11 + this.qb * this.qb * dt;
    this.P = [n00, n01, n10, n11];
  }
  update(z: number, r: number) {
    const [p00, p01, p10, p11] = this.P;
    const s = p00 + r * r;
    const k0 = p00 / s, k1 = p10 / s;
    const y = z - this.v;
    this.v = Math.max(0, this.v + k0 * y);
    this.b += k1 * y;
    this.P = [(1 - k0) * p00, (1 - k0) * p01, p10 - k1 * p00, p11 - k1 * p01];
  }
  reset(v: number) { this.v = v; this.b = 0; this.P = [1, 0, 0, 1]; }
}

export interface FusedSpeed { t: number; v: number }

/**
 * Live fusion engine. Feed motion() at sensor rate and gps() at fix rate; read speedAt()/state.
 */
export class MotionFusion {
  readonly log = new ImuLog();
  readonly axis = new AxisLearner();
  private split = new GravitySplitter();
  private kf = new SpeedKalman();
  private lastImuT = 0;
  private lastGps: GpsIn | null = null;
  private faults = 0;
  private trace: FusedSpeed[] = [];
  private stillSince: number | null = null;

  /**
   * Manual recalibration (car parked, phone still): forget how the phone sits in the mount and relearn
   * "down" straight away. Forward is relearned on the next launch or acceleration.
   */
  recalibrate() {
    this.split = new GravitySplitter();
    this.split.still = true;
    this.axis.reset();
    this.kf.reset(0);
    this.faults = 0;
    this.stillSince = null;
    this.trace = [];
  }

  /** True if the phone has been still for the last `ms` (horizontal acceleration below ~0.06 g). */
  isStill(ms = 1000): boolean {
    const last = this.log.last;
    if (!last) return false;
    const pts = this.log.range(last.t - ms, last.t);
    return pts.length >= Math.max(8, ms / 1000 * 15) && pts.every((p) => p.mag < 0.6);
  }

  /** Process one motion event (accelerations in m/s², phone frame). */
  motion(t: number, aig: V3 | null, lin: V3 | null) {
    const dt = this.lastImuT ? (t - this.lastImuT) / 1000 : 0.016;
    if (dt <= 0) return;
    this.lastImuT = t;
    const h = this.split.process(Math.min(dt, 0.2), aig, lin);
    if (!h) return;
    this.log.push({ t, h, mag: norm(h) });
    if (this.state === 'fused' && this.axis.forward) {
      this.kf.predict(dot(h, this.axis.forward), dt);
      this.pushTrace(t, this.kf.v);
    }
  }

  gps(s: GpsIn) {
    const prev = this.lastGps;
    this.lastGps = s;
    if (prev && s.t > prev.t) {
      const dtS = (s.t - prev.t) / 1000;
      if (dtS <= 2.5) {
        const pts = this.log.range(prev.t, s.t);
        if (pts.length >= 5) {
          const mean = pts.reduce<V3>((m, p) => add(m, p.h), [0, 0, 0]).map((x) => x / pts.length) as V3;
          const dv = (s.speed - prev.speed) / dtS;
          // Launch from standstill: direction of the first strong push is forward.
          if (prev.speed < 0.5 && s.speed > 1.5 && dv > 1) this.axis.seed(mean);
          this.axis.add(mean, dv);
        }
      }
    }
    this.split.still = s.speed < 0.4;
    // Zero-velocity update when parked: removes drift and bias.
    const recent = this.log.range(s.t - 600, s.t);
    const quiet = recent.length > 5 && recent.every((p) => p.mag < 0.35);
    if (s.speed < 0.4 && quiet) {
      this.stillSince ??= s.t;
      this.kf.reset(0);
      if (recent.length) this.kf.b = 0;
    } else this.stillSince = null;

    if (this.state === 'fused') {
      const err = s.speed - this.kf.v;
      if (Math.abs(err) > 3) { // disagreement: trust GPS, count a fault
        this.faults++;
        this.kf.reset(s.speed);
        if (this.faults >= 3) { this.axis.reset(); this.faults = 0; }
      } else {
        this.faults = Math.max(0, this.faults - 0.25);
        const r = Math.max(0.2, Math.min(2, (s.accuracy ?? 5) * 0.05));
        this.kf.update(s.speed, r);
      }
    } else {
      this.kf.reset(s.speed);
    }
    this.pushTrace(s.t, this.state === 'fused' ? this.kf.v : s.speed);
  }

  private pushTrace(t: number, v: number) {
    this.trace.push({ t, v });
    if (this.trace.length > 4000) this.trace.splice(0, this.trace.length - 3000);
  }

  get state(): FusionState {
    if (!this.lastImuT) return 'gps';
    const last = this.log.last;
    if (!last || (this.lastGps && Math.abs(this.lastGps.t - last.t) > 2000 && Date.now() - last.t > 1000)) return 'gps';
    return this.axis.forward && this.axis.confidence >= 0.6 ? 'fused' : 'learning';
  }

  /** Best speed now (or at time t). Dead-reckons up to MAX_BRIDGE_S after the last GPS fix. */
  speedAt(t: number): number | null {
    const g = this.lastGps;
    if (!g) return null;
    if ((t - g.t) / 1000 > MAX_BRIDGE_S) return null;
    if (this.state !== 'fused') return g.speed;
    return this.kf.v;
  }

  /** Fused speed samples in [t0, t1] (for timing between fixes). */
  traceRange(t0: number, t1: number): FusedSpeed[] {
    return this.trace.filter((p) => p.t >= t0 && p.t <= t1);
  }

  /** Time of a line crossing at distance fraction f between fixes at t0 and t1 (linear when not fused). */
  crossingTime(t0: number, t1: number, f: number): number {
    const lin = t0 + f * (t1 - t0);
    if (this.state !== 'fused') return lin;
    const tr = this.traceRange(t0 - 1, t1 + 1);
    if (tr.length < 6) return lin;
    return timeAtDistanceFraction(t0, tr[0].v, t1, tr[tr.length - 1].v, f, tr.slice(1, -1));
  }

  get forward(): V3 | null { return this.state === 'fused' ? this.axis.forward : null; }
  /** "Up" in the phone frame (from the gravity estimate), if known. */
  get up(): V3 | null { return this.split.up; }
}

/**
 * Time at which the fraction `f` (0..1) of the distance between two fixes was covered, using the speed
 * profile between them (dead reckoning) instead of assuming constant speed. The profile is corrected so
 * that it starts and ends at the GPS speeds. Falls back to linear time when there is no usable profile.
 */
export function timeAtDistanceFraction(t0: number, v0: number, t1: number, v1: number, f: number, profile: FusedSpeed[]): number {
  const lin = t0 + f * (t1 - t0);
  const pts = profile.filter((p) => p.t > t0 && p.t < t1);
  if (pts.length < 4 || t1 <= t0) return lin;
  const series = [{ t: t0, v: v0 }, ...pts, { t: t1, v: v1 }];
  // Linear drift correction so the profile meets both GPS speeds.
  const startErr = 0, endErr = v1 - (pts[pts.length - 1].v);
  const corr = series.map((p) => ({ t: p.t, v: Math.max(0, p.v + startErr + endErr * ((p.t - t0) / (t1 - t0))) }));
  let total = 0;
  const cum = [0];
  for (let i = 1; i < corr.length; i++) { total += ((corr[i].v + corr[i - 1].v) / 2) * ((corr[i].t - corr[i - 1].t) / 1000); cum.push(total); }
  if (total <= 0.01) return lin;
  const target = f * total;
  for (let i = 1; i < corr.length; i++) {
    if (cum[i] >= target) {
      const seg = cum[i] - cum[i - 1];
      const k = seg > 0 ? (target - cum[i - 1]) / seg : 0;
      const t = corr[i - 1].t + k * (corr[i].t - corr[i - 1].t);
      // Never move a crossing by more than half the interval away from the linear estimate.
      const half = (t1 - t0) / 2;
      return Math.min(lin + half, Math.max(lin - half, t));
    }
  }
  return lin;
}

/**
 * Launch refinement for runs from standstill.
 * Finds the moment the car actually started moving (accelerometer onset) near the GPS launch time, then
 * the time the launch threshold speed was reached by integrating acceleration from that moment.
 * Returns the refined start time (ms) or null when the motion data does not clearly show a launch.
 */
export function refineLaunchStart(gpsStartT: number, thresholdMs: number, log: ImuPoint[]): number | null {
  const win = log.filter((p) => p.t >= gpsStartT - 2500 && p.t <= gpsStartT + 1500);
  if (win.length < 20) return null;
  // Smooth magnitude (~60 ms window)
  const sm = win.map((p, i) => {
    let s = 0, n = 0;
    for (let j = i; j >= 0 && win[i].t - win[j].t <= 60; j--) { s += win[j].mag; n++; }
    return { t: p.t, m: s / n };
  });
  const ON = 0.10 * G, QUIET = 0.05 * G;
  // First sustained push (>= 150 ms above ON) near the GPS start. Linear interpolation of a launch between
  // two fixes puts the GPS start too EARLY (speed rises faster than linearly), so look later as well.
  let pushIdx = -1;
  for (let i = 0; i < sm.length; i++) {
    if (sm[i].t < gpsStartT - 1500 || sm[i].t > gpsStartT + 1200) continue;
    if (sm[i].m < ON) continue;
    let j = i;
    while (j < sm.length && sm[j].m >= ON * 0.7) j++;
    if (j < sm.length && sm[j - 1].t - sm[i].t >= 150) { pushIdx = i; break; }
    if (j >= sm.length && sm[sm.length - 1].t - sm[i].t >= 150) { pushIdx = i; break; }
  }
  if (pushIdx < 0) return null;
  // Walk back to the last quiet moment before the push: that is the onset.
  let on = pushIdx;
  while (on > 0 && sm[on - 1].m > QUIET && sm[pushIdx].t - sm[on - 1].t < 400) on--;
  // There must have been a quiet (standing) period before the onset.
  const before = sm.filter((p) => p.t < sm[on].t && p.t >= sm[on].t - 400);
  if (before.length < 5 || before.some((p) => p.m > ON)) return null;
  // Integrate from onset until the threshold speed is reached.
  let v = 0;
  for (let i = on + 1; i < win.length; i++) {
    const dt = (win[i].t - win[i - 1].t) / 1000;
    v += ((win[i].mag + win[i - 1].mag) / 2) * dt;
    if (v >= thresholdMs) {
      const t = win[i].t;
      return Math.abs(t - gpsStartT) <= 1500 ? t : null;
    }
  }
  return null;
}

/**
 * Finish refinement for speed targets: the time the target speed was reached between the two GPS fixes
 * that bracket it, using forward acceleration integrated from the earlier fix and corrected to the later fix.
 */
export function refineSpeedCrossing(a: GpsIn, b: GpsIn, level: number, forward: V3, log: ImuPoint[]): number | null {
  if (!(b.t > a.t) || (b.t - a.t) > 2500 || a.speed > level || b.speed < level) return null;
  const pts = log.filter((p) => p.t > a.t && p.t < b.t);
  if (pts.length < 10) return null;
  const prof: FusedSpeed[] = [];
  let v = a.speed, lastT = a.t;
  for (const p of pts) { v += dot(p.h, forward) * ((p.t - lastT) / 1000); lastT = p.t; prof.push({ t: p.t, v }); }
  v += dot(pts[pts.length - 1].h, forward) * ((b.t - lastT) / 1000);
  const err = b.speed - v;
  const corr = prof.map((p) => ({ t: p.t, v: p.v + err * ((p.t - a.t) / (b.t - a.t)) }));
  const series = [{ t: a.t, v: a.speed }, ...corr, { t: b.t, v: b.speed }];
  for (let i = 1; i < series.length; i++) {
    if (series[i - 1].v < level && series[i].v >= level) {
      const k = (level - series[i - 1].v) / (series[i].v - series[i - 1].v);
      return series[i - 1].t + k * (series[i].t - series[i - 1].t);
    }
  }
  return null;
}
