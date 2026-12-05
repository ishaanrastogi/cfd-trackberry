import { describe, expect, it } from 'vitest';
import { LapTimer } from '../src/utils/laps';
import { calibrate, gpsG, sensorG } from '../src/utils/gforce';
import { destination } from '../src/utils/geo';

/** Generate fixes driving around a circle of radius r at constant speed v (synthetic test fixture). */
function circleLaps(laps: number, r = 200, v = 30, hz = 5) {
  const c: [number, number] = [12.97, 77.59];
  const circ = 2 * Math.PI * r;
  const period = circ / v;
  const out: { t: number; lat: number; lon: number; speed: number; heading: number }[] = [];
  const n = Math.round(laps * period * hz);
  for (let i = 0; i <= n; i++) {
    const t = i / hz;
    const ang = (t / period) * 360; // bearing from centre, clockwise
    const [lat, lon] = destination(c[0], c[1], ang, r);
    out.push({ t: 1_700_000_000_000 + t * 1000, lat, lon, speed: v, heading: (ang + 90) % 360 });
  }
  return { out, period, c, r };
}

describe('LapTimer', () => {
  it('times laps on a circular track', () => {
    const { out, period, c, r } = circleLaps(3.2);
    // Gate at bearing 10° from centre, heading tangent (clockwise motion).
    const [glat, glon] = destination(c[0], c[1], 10, r);
    const lt = new LapTimer({ lat: glat, lon: glon, heading: 100, widthM: 30 }, 10);
    const events = out.map((s) => lt.push(s)).filter(Boolean);
    expect(events[0]!.type).toBe('start');
    expect(lt.laps.length).toBe(3);
    for (const l of lt.laps) expect(l.timeS).toBeCloseTo(period, 0);
  });
  it('ignores crossings in the wrong direction', () => {
    const { out, c, r } = circleLaps(2);
    const [glat, glon] = destination(c[0], c[1], 10, r);
    const lt = new LapTimer({ lat: glat, lon: glon, heading: 280, widthM: 30 }, 10);
    out.forEach((s) => lt.push(s));
    expect(lt.lapStartT).toBeNull();
  });
});

describe('G-force', () => {
  it('GPS longitudinal g from dv/dt', () => {
    const g = gpsG({ t: 0, speed: 10, heading: 0 }, { t: 1000, speed: 19.80665, heading: 0 })!;
    expect(g.lon).toBeCloseTo(1, 3);
    expect(g.lat).toBeCloseTo(0, 6);
  });
  it('GPS lateral g from v·dψ/dt on a circle (v²/r)', () => {
    const v = 30, r = 200;
    const dPsiDeg = ((v / r) * 0.2 * 180) / Math.PI; // 0.2 s step
    const g = gpsG({ t: 0, speed: v, heading: 90 }, { t: 200, speed: v, heading: 90 + dPsiDeg })!;
    expect(g.lat).toBeCloseTo((v * v) / r / 9.80665, 2);
  });
  it('sensor projection removes gravity', () => {
    const cal = calibrate([0, 9.80665, 0])!; // phone upright portrait
    const g0 = sensorG([0, 9.80665, 0], cal);
    expect(Math.abs(g0.lon)).toBeLessThan(1e-9);
    expect(Math.abs(g0.lat)).toBeLessThan(1e-9);
    const gl = sensorG([4.9, 9.80665, 0], cal);
    expect(gl.lat).toBeCloseTo(0.5, 3);
  });
});
