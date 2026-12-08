import { describe, expect, it } from 'vitest';
import { analyzeRun, BUILT_IN_TESTS } from '../src/utils/performance';
import { refineRunWithSensors } from '../src/utils/fusionRun';
import { MotionFusion, refineLaunchStart, refineSpeedCrossing, timeAtDistanceFraction, type V3 } from '../src/utils/fusion';

const G = 9.80665;
// Phone mounted at an odd angle: gravity and forward in the phone frame (orthonormal).
const up: V3 = [0.2, 0.7, 0.68];
const nUp = Math.hypot(...up); const U = up.map((x) => x / nUp) as V3;
const fwdRaw: V3 = [1, -0.3, 0]; // make perpendicular to U
const d = fwdRaw[0] * U[0] + fwdRaw[1] * U[1] + fwdRaw[2] * U[2];
const F0 = fwdRaw.map((x, i) => x - d * U[i]) as V3; const nF = Math.hypot(...F0); const F = F0.map((x) => x / nF) as V3;

let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

/** Speed profile: stop, launch at tLaunch with accel a until vMax, cruise, brake, repeat. */
function profile(t: number, tLaunch: number) {
  const cycle = 30; // s
  const local = t - tLaunch;
  if (local < 0) return { v: 0, a: 0 };
  const c = local % cycle;
  const a = 5, vMax = 30;
  const tAcc = vMax / a; // 6 s
  if (c < tAcc) return { v: a * c, a };
  if (c < 15) return { v: vMax, a: 0 };
  if (c < 15 + vMax / 4) return { v: vMax - 4 * (c - 15), a: -4 };
  return { v: 0, a: 0 };
}

function simulate(tLaunch: number, durS: number, noise = 0.25, linSign = 1, noLin = false) {
  const f = new MotionFusion();
  const T0 = 1_700_000_000_000;
  const gps: { t: number; speed: number }[] = [];
  for (let k = 0; k <= durS * 60; k++) {
    const ts = k / 60; const t = T0 + ts * 1000;
    const { a } = profile(ts, tLaunch);
    const lin: V3 = [F[0] * a + rnd() * noise, F[1] * a + rnd() * noise, F[2] * a + rnd() * noise];
    const aig: V3 = [lin[0] + U[0] * G, lin[1] + U[1] * G, lin[2] + U[2] * G];
    f.motion(t, aig, noLin ? null : (lin.map((x) => x * linSign) as V3));
    if (k % 60 === 0) { const s = { t, speed: profile(ts, tLaunch).v }; gps.push(s); f.gps(s); }
  }
  return { f, gps, T0 };
}

describe('sensor fusion', () => {
  it('learns the forward axis of a tilted phone and tracks speed between fixes', () => {
    const { f, T0 } = simulate(2.4, 70);
    expect(f.state).toBe('fused');
    const fw = f.forward!;
    expect(fw[0] * F[0] + fw[1] * F[1] + fw[2] * F[2]).toBeGreaterThan(0.95);
    // Fused trace during the 3rd acceleration phase vs truth (GPS-hold would be off by up to 5 m/s).
    const tr = f.traceRange(T0 + 63.0 * 1000, T0 + 66.9 * 1000);
    const err = tr.map((p) => Math.abs(p.v - profile((p.t - T0) / 1000, 2.4).v));
    expect(Math.max(...err)).toBeLessThan(1.0);
  });

  it('finds the launch moment from the accelerometer', () => {
    const tLaunch = 2.37; // between GPS fixes at 2 s and 3 s
    const { f, T0 } = simulate(tLaunch, 8);
    const thr = 1 / 3.6;
    const truth = T0 + (tLaunch + thr / 5) * 1000;
    const gpsLinear = T0 + 2000 + (thr / profile(3, tLaunch).v) * 1000; // linear between 0 at 2 s and v at 3 s
    const refined = refineLaunchStart(gpsLinear, thr, f.log.range(T0, T0 + 10000))!;
    expect(refined).not.toBeNull();
    expect(Math.abs(refined - truth)).toBeLessThan(40);
    expect(Math.abs(gpsLinear - truth)).toBeGreaterThan(300); // what GPS alone gets wrong
  });

  it('times a speed target between two fixes', () => {
    const tLaunch = 2.37;
    const { f, T0 } = simulate(tLaunch, 10);
    const level = 100 / 3.6; // reached at tLaunch + 5.556 s = 7.926 s
    const a = { t: T0 + 7000, speed: profile(7, tLaunch).v }, b = { t: T0 + 8000, speed: profile(8, tLaunch).v };
    const t = refineSpeedCrossing(a, b, level, F, f.log.range(T0, T0 + 10000))!;
    expect(Math.abs(t - (T0 + (tLaunch + level / 5) * 1000))).toBeLessThan(25);
  });

  it('places a line crossing using the speed profile', () => {
    // Accelerating 10 → 20 m/s over 1 s: 15 m covered; the half-distance point is reached after 0.5 s? no:
    // s(t) = 10t + 5t² = 7.5 → t = 0.5811 s (linear-in-time would say 0.5 s).
    const prof = Array.from({ length: 59 }, (_, i) => ({ t: (i + 1) * (1000 / 60), v: 10 + 10 * ((i + 1) / 60) }));
    const t = timeAtDistanceFraction(0, 10, 1000, 20, 0.5, prof);
    expect(Math.abs(t - 581.1)).toBeLessThan(5);
  });

  it('falls back to GPS without motion data', () => {
    const f = new MotionFusion();
    f.gps({ t: 1000, speed: 12 });
    expect(f.state).toBe('gps');
    expect(f.speedAt(1500)).toBe(12);
    expect(f.speedAt(5000)).toBeNull(); // beyond the bridging window
  });
  it.each([2.05, 2.37, 2.93])('sharpens a 0-100 km/h run, launch at %s s (GPS-only vs fused vs truth)', (tLaunch) => {
    const { f, gps } = simulate(tLaunch, 12);
    const def = BUILT_IN_TESTS.find((t) => t.id === '0-100')!;
    const samples = gps.map((g) => ({ ...g, accuracy: 3 }));
    const raw = analyzeRun(samples, def, { launchThresholdKmh: 1 });
    const truth = (100 / 3.6 - 1 / 3.6) / 5; // 5.50 s
    const fused = refineRunWithSensors(raw, samples, def, 1, f.log.range(0, Infinity), F);
    expect(fused.fusion).toBeTruthy();
    expect(Math.abs(fused.elapsedS! - truth)).toBeLessThan(0.05);
    expect(Math.abs(raw.elapsedS! - truth)).toBeGreaterThan(Math.abs(fused.elapsedS! - truth));
  });
  it.each([['flipped linear-acceleration sign', -1, false], ['no OS gravity split (low-pass)', 1, true]] as const)('handles Android sensor differences: %s', (_n, sign, noLin) => {
    const { f, T0 } = simulate(2.4, 70, 0.25, sign, noLin);
    expect(f.state).toBe('fused');
    const tr = f.traceRange(T0 + 63.0 * 1000, T0 + 66.9 * 1000);
    const err = tr.map((p) => Math.abs(p.v - profile((p.t - T0) / 1000, 2.4).v));
    expect(Math.max(...err)).toBeLessThan(noLin ? 2.0 : 1.0);
  });
});
