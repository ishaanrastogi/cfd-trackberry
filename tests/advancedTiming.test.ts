import { describe, expect, it } from 'vitest';
import { analyzeRun, BUILT_IN_TESTS } from '../src/utils/performance';
import { packImu, retimeRun, unpackImu } from '../src/utils/fusedRun';
import type { ImuPoint, V3 } from '../src/utils/fusion';

const G = 9.80665;
// Forward axis in the phone frame (odd mount angle) and a sideways axis for wobble.
const F: V3 = (() => { const v: V3 = [0.8, -0.5, 0.33]; const n = Math.hypot(...v); return v.map((x) => x / n) as V3; })();
const S: V3 = (() => { const v: V3 = [0.5, 0.8, 0]; const n = Math.hypot(...v); return v.map((x) => x / n) as V3; })();
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

// Realistic launch: acceleration fades with speed, v(t) = 48 (1 - e^(-t/8)) m/s.
const VMAX = 48, TAU = 8;
const vAt = (t: number) => (t <= 0 ? 0 : VMAX * (1 - Math.exp(-t / TAU)));
const aAt = (t: number) => (t <= 0 ? 0 : (VMAX / TAU) * Math.exp(-t / TAU));
const tFor = (kmh: number) => -TAU * Math.log(1 - kmh / 3.6 / VMAX);

const T0 = 1_700_000_000_000;
function sim(opts: { tLaunch: number; gapMs?: number; imu?: boolean; wobble?: [number, number] }) {
  const { tLaunch, gapMs = 1020, imu = true, wobble } = opts;
  const gps: { t: number; speed: number; accuracy: number }[] = [];
  for (let t = 0; t <= 14_000; t += gapMs) gps.push({ t: T0 + t, speed: vAt(t / 1000 - tLaunch), accuracy: 3 });
  const pts: ImuPoint[] = [];
  if (imu) for (let k = 0; k <= 14 * 60; k++) {
    const ts = k / 60, a = aAt(ts - tLaunch);
    let w = 0;
    if (wobble && ts >= wobble[0] && ts < wobble[1]) w = 0.25 * G * Math.sin(2 * Math.PI * 4 * ts);
    const h: V3 = [0, 1, 2].map((i) => F[i] * a + S[i] * w + rnd() * 0.2) as V3;
    pts.push({ t: T0 + ts * 1000, h, mag: Math.hypot(...h) });
  }
  return { gps, pts };
}
const def = (id: string) => BUILT_IN_TESTS.find((t) => t.id === id)!;
const truth = (kmh: number, from = 1) => tFor(kmh) - tFor(from);

describe('advanced timing', () => {
  it.each([2.05, 2.37, 2.93])('0-60 with motion sensors, launch at %s s: exact time, splits not snapped', (tLaunch) => {
    const { gps, pts } = sim({ tLaunch });
    const raw = analyzeRun(gps, def('0-60'), { launchThresholdKmh: 1, maxInterpolationGapS: 2.5 });
    const { result, forward } = retimeRun(raw, gps, def('0-60'), 1, pts, null);
    expect(forward).not.toBeNull();
    expect(result.fusion?.mode).toBe('fused');
    expect(Math.abs(result.elapsedS! - truth(60))).toBeLessThan(0.03);
    const s30 = result.splits.find((s) => s.label === '0–30')!;
    const s50 = result.splits.find((s) => s.label === '0–50')!;
    expect(Math.abs(s30.elapsedS - truth(30))).toBeLessThan(0.03);
    expect(Math.abs(s50.elapsedS - truth(50))).toBeLessThan(0.03);
    expect(result.uncertaintyS).toBeGreaterThan(0);
    expect(result.uncertaintyS).toBeLessThan(0.1);
  });

  it('GPS only with gaps just over 1 s: interpolated between points, never snapped', () => {
    const { gps, pts } = sim({ tLaunch: 2.4, imu: false });
    const raw = analyzeRun(gps, def('0-100'), { launchThresholdKmh: 1, maxInterpolationGapS: 2.5 });
    const { result } = retimeRun(raw, gps, def('0-100'), 1, pts, null);
    expect(result.fusion?.mode).toBe('interpolated');
    // Not a whole number of GPS gaps from the start (that would be snapping).
    for (const s of result.splits) expect(Math.abs((s.elapsedS / 1.02) - Math.round(s.elapsedS / 1.02))).toBeGreaterThan(0.02);
    expect(Math.abs(result.elapsedS! - truth(100))).toBeLessThan(0.5);
    expect(result.uncertaintyS).toBeGreaterThanOrEqual(0.2);
  });

  it('ignores phone wobble in the mount before the launch', () => {
    const tLaunch = 3.4;
    const { gps, pts } = sim({ tLaunch, wobble: [0.5, 2.4] });
    const raw = analyzeRun(gps, def('0-60'), { launchThresholdKmh: 1, maxInterpolationGapS: 2.5 });
    const { result } = retimeRun(raw, gps, def('0-60'), 1, pts, null);
    const startS = (result.startT! - T0) / 1000;
    expect(result.fusion?.mode).toBe('fused');
    expect(Math.abs(startS - (tLaunch + tFor(1)))).toBeLessThan(0.05);
    expect(Math.abs(result.elapsedS! - truth(60))).toBeLessThan(0.03);
  });

  it('quarter mile with motion sensors', () => {
    const { gps, pts } = sim({ tLaunch: 2.2 });
    gps.push(...Array.from({ length: 12 }, (_, i) => ({ t: T0 + 14_280 + i * 1020, speed: vAt((14_280 + i * 1020) / 1000 - 2.2), accuracy: 3 })));
    const more = sim({ tLaunch: 2.2 }).pts; // reuse shape; extend motion to 26 s
    for (let k = 14 * 60 + 1; k <= 26 * 60; k++) { const ts = k / 60, a = aAt(ts - 2.2); const h = F.map((x) => x * a) as V3; more.push({ t: T0 + ts * 1000, h, mag: Math.hypot(...h) }); }
    const raw = analyzeRun(gps, def('quarter'), { launchThresholdKmh: 1, maxInterpolationGapS: 2.5 });
    const { result } = retimeRun(raw, gps, def('quarter'), 1, more, null);
    // Truth: solve distance 402.336 m from launch threshold.
    const t1 = 2.2 + tFor(1); let d = 0, t = t1; while (d < 402.336) { d += vAt(t - 2.2) * 0.0005; t += 0.0005; }
    expect(result.fusion?.mode).toBe('fused');
    expect(Math.abs(result.elapsedS! - (t - t1))).toBeLessThan(0.06);
    expect(pts.length).toBeGreaterThan(0);
  });

  it('packs motion data for storage and unpacks it', () => {
    const { pts } = sim({ tLaunch: 2 });
    const packed = packImu(pts, F)!;
    expect(packed.t.length).toBe(pts.length);
    const back = unpackImu(packed);
    expect(Math.abs(back[100].t - pts[100].t)).toBeLessThan(1);
    expect(Math.abs(back[300].h[0] - pts[300].h[0])).toBeLessThan(0.001);
  });
});

describe('manual recalibration', () => {
  it('forgets the mount, relearns down while still, and reports stillness', async () => {
    const { MotionFusion } = await import('../src/utils/fusion');
    const f = new MotionFusion();
    const up: V3 = [0, 0.6, 0.8];
    let t = T0;
    const feed = (n: number, shake = 0) => { for (let i = 0; i < n; i++) { t += 1000 / 60; const w = shake * Math.sin(i); f.motion(t, [up[0] * G + w, up[1] * G, up[2] * G], null); } };
    feed(120);
    expect(f.isStill(1000)).toBe(true);
    feed(60, 3);
    expect(f.isStill(1000)).toBe(false);
    f.axis.seed(F);
    f.recalibrate();
    expect(f.axis.forward).toBeNull();
    feed(90);
    expect(f.isStill(1000)).toBe(true);
  });
});
