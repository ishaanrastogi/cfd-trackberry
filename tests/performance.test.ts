import { describe, expect, it } from 'vitest';
import { analyzeRun, BUILT_IN_TESTS, RunDetector, MILE } from '../src/utils/performance';
import { kmhToMs } from '../src/utils/units';
import { constantAccelFixes, toPerf } from './fixtures';

const test = (id: string) => BUILT_IN_TESTS.find((t) => t.id === id)!;

describe('speed tests', () => {
  it('0–100 at constant 4 m/s² ≈ 6.94 s (10 Hz)', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 4, preRoll: 2, duration: 12 }));
    const r = analyzeRun(s, test('0-100'));
    expect(r.completed).toBe(true);
    const expected = kmhToMs(100) / 4 - kmhToMs(1) / 4; // from 1 km/h launch threshold
    expect(r.elapsedS!).toBeCloseTo(expected, 2);
    expect(r.avgAccelMs2!).toBeGreaterThan(3.9);
    expect(r.quality.grade).toBe('good');
    // distance = v²/(2a)
    expect(r.distanceM!).toBeCloseTo(kmhToMs(100) ** 2 / 8, 0);
    expect(r.splits.find((x) => x.label === '0–60')).toBeDefined();
  });

  it('60–100 rolling ≈ 2.78 s at 4 m/s²', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 4, preRoll: 0, duration: 10, startSpeed: kmhToMs(40) }));
    const r = analyzeRun(s, test('60-100'));
    expect(r.completed).toBe(true);
    expect(r.elapsedS!).toBeCloseTo((kmhToMs(100) - kmhToMs(60)) / 4, 2);
  });

  it('rolling test fails when start speed is never crossed from below', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 2, preRoll: 0, duration: 10, startSpeed: kmhToMs(70) }));
    const r = analyzeRun(s, test('60-100'));
    expect(r.completed).toBe(false);
    expect(r.failureReason).toMatch(/never crossed/);
  });

  it('at 1 Hz with gaps > interpolation limit uses conservative timestamps (never faster)', () => {
    const s = toPerf(constantAccelFixes({ hz: 1, accel: 4, preRoll: 2, duration: 12 }));
    const r = analyzeRun(s, test('0-100'), { maxInterpolationGapS: 0.5 });
    expect(r.completed).toBe(true);
    const trueTime = kmhToMs(100) / 4 - kmhToMs(1) / 4;
    expect(r.elapsedS!).toBeGreaterThanOrEqual(trueTime);
    expect(r.startEstimated).toBe(false);
    expect(r.endEstimated).toBe(false);
    expect(r.quality.issues.join(' ')).toMatch(/sample rate|Gap/);
  });

  it('marks interpolated crossings as estimated', () => {
    const s = toPerf(constantAccelFixes({ hz: 1, accel: 4, preRoll: 2, duration: 12 }));
    const r = analyzeRun(s, test('0-100'), { maxInterpolationGapS: 1.0 });
    expect(r.completed).toBe(true);
    expect(r.endEstimated).toBe(true);
    expect(r.elapsedS!).toBeCloseTo(kmhToMs(100) / 4 - kmhToMs(1) / 4, 2);
  });

  it('invalidates a run with a GPS dropout instead of bridging it', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 4, preRoll: 2, duration: 12, dropout: [4, 7] }));
    const r = analyzeRun(s, test('0-100'));
    expect(r.completed).toBe(false);
    expect(r.failureReason).toMatch(/gap/i);
  });

  it('fails if target not reached', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 2, preRoll: 1, duration: 5 }));
    const r = analyzeRun(s, test('0-100'));
    expect(r.completed).toBe(false);
    expect(r.peakSpeedKmh!).toBeLessThan(100);
  });

  it('flags derived-speed runs as lower quality', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 4, preRoll: 2, duration: 12 })).map((x) => ({ ...x, speedSource: 'derived' as const }));
    const r = analyzeRun(s, test('0-100'));
    expect(r.quality.score).toBeLessThan(100);
    expect(r.quality.issues.join(' ')).toMatch(/derived/);
  });

  it('custom 0–30 test works', () => {
    const s = toPerf(constantAccelFixes({ hz: 5, accel: 3, preRoll: 1, duration: 6 }));
    const r = analyzeRun(s, { id: 'c', name: '0–30', kind: 'speed', fromKmh: 0, toKmh: 30, builtIn: false });
    expect(r.completed).toBe(true);
    expect(r.elapsedS!).toBeCloseTo((kmhToMs(30) - kmhToMs(1)) / 3, 2);
  });
});

describe('distance tests', () => {
  it('1/4 mile at 5 m/s² ≈ sqrt(2d/a)', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 5, preRoll: 2, duration: 18 }));
    const r = analyzeRun(s, test('quarter'));
    expect(r.completed).toBe(true);
    const d = MILE / 4;
    // Launch threshold (1 km/h) is crossed at t=v/a; distance prior to that is negligible.
    const tLaunch = kmhToMs(1) / 5;
    const dLaunch = 0.5 * 5 * tLaunch ** 2;
    const expected = Math.sqrt((2 * (d + dLaunch)) / 5) - tLaunch;
    expect(r.elapsedS!).toBeCloseTo(expected, 1);
    expect(r.trapSpeedKmh!).toBeCloseTo(Math.sqrt(2 * 5 * d) * 3.6, 0);
    expect(r.splits.map((x) => x.label)).toContain('1/8 mile');
  });

  it('1/8 mile', () => {
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 5, preRoll: 2, duration: 12 }));
    const r = analyzeRun(s, test('eighth'));
    expect(r.completed).toBe(true);
    const tL = kmhToMs(1) / 5;
    expect(r.elapsedS!).toBeCloseTo(Math.sqrt((2 * (MILE / 8 + 0.5 * 5 * tL * tL)) / 5) - tL, 2);
  });
});

describe('RunDetector (auto detection)', () => {
  it('arms at standstill and completes 0–100', () => {
    const det = new RunDetector(test('0-100'));
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 4, preRoll: 2, duration: 12 }));
    const states = new Set<string>();
    for (const x of s) states.add(det.push(x).state);
    expect(states.has('ready')).toBe(true);
    expect(states.has('running')).toBe(true);
    expect(det.status.state).toBe('completed');
    expect(det.status.result!.elapsedS!).toBeCloseTo(kmhToMs(99) / 4, 1);
  });

  it('does not arm when already moving', () => {
    const det = new RunDetector(test('0-100'));
    const s = toPerf(constantAccelFixes({ hz: 10, accel: 2, preRoll: 0, duration: 20, startSpeed: 10 }));
    for (const x of s) det.push(x);
    expect(det.status.state).toBe('waiting');
  });
});
