import { describe, expect, it } from 'vitest';
import { buildTelemetry, gpsGSeries, motionSensorRows, sensorGSeries, speedInterpolator } from '../src/utils/trackTelemetry';
import type { TrackSession } from '../src/types';

const M = 1 / 111320; // deg latitude per metre at the equator

/** Circle of radius r (m), driven clockwise (right turn) at v m/s, sampled at 1 Hz. */
function circle(r: number, v: number, n: number) {
  const w = v / r; // rad/s
  return Array.from({ length: n }, (_, i) => {
    const a = w * i; // angle from north, clockwise
    return { t: 1_000_000 + i * 1000, lat: r * Math.cos(a) * M, lon: r * Math.sin(a) * M, speed: v, accuracy: 3 };
  });
}

describe('track telemetry', () => {
  it('gets lateral G from a constant-speed right-hand circle (v²/r) and ~0 longitudinal', () => {
    const pts = circle(100, 20, 30);
    const g = gpsGSeries(pts);
    const mid = g.slice(3, -3);
    for (const p of mid) {
      expect(p.lat).toBeGreaterThan(0); // turning right is positive
      expect(p.lat).toBeCloseTo(400 / 100 / 9.80665, 1); // ≈0.41 g
      expect(Math.abs(p.lon)).toBeLessThan(0.02);
    }
  });

  it('gets longitudinal G from speed changes (braking negative)', () => {
    const pts = Array.from({ length: 10 }, (_, i) => ({ t: i * 1000, lat: i * 20 * M, lon: 0, speed: 30 - i * 5, accuracy: 3 }));
    const g = gpsGSeries(pts);
    expect(g[4].lon).toBeCloseTo(-5 / 9.80665, 2);
  });

  it('uses motion sensors when the forward axis is known, in car-frame G', () => {
    // Phone flat: up = +z, forward = +y, right = +x. 0.5 g braking and 0.3 g to the right.
    const imu = { t0: 0, t: Array.from({ length: 50 }, (_, i) => i * 20), hx: Array(50).fill(0.3 * 9.80665), hy: Array(50).fill(-0.5 * 9.80665), hz: Array(50).fill(0), forward: [0, 1, 0] as [number, number, number], up: [0, 0, 1] as [number, number, number] };
    const g = sensorGSeries(imu)!;
    expect(g.length).toBeGreaterThan(5);
    expect(g[2].lon).toBeCloseTo(-0.5, 3);
    expect(g[2].lat).toBeCloseTo(0.3, 3);
    const rows = motionSensorRows(imu, 0, speedInterpolator([{ t: 0, speed: 10 }, { t: 1000, speed: 20 }]));
    expect(rows[25].longitudinal_g).toBeCloseTo(-0.5, 3);
    expect(rows[25].lateral_g).toBeCloseTo(0.3, 3);
    expect(rows[25].speed_kmh).toBeCloseTo(54, 0);
    // Without a forward axis the car-frame columns stay empty.
    expect(sensorGSeries({ ...imu, forward: null })).toBeNull();
    expect(motionSensorRows({ ...imu, forward: null }, 0)[0].longitudinal_g).toBeNull();
  });

  it('numbers rows by lap and restarts lap distance at each lap', () => {
    const pts = circle(100, 20, 70);
    const s: TrackSession = {
      id: 'x', name: 'T', startedAt: pts[0].t, endedAt: pts[69].t, gate: { lat: 100 * M, lon: 0, heading: 90, widthM: 30 }, finish: null,
      laps: [{ n: 1, timeS: 31, startT: pts[1].t, endT: pts[32].t, estimated: false }, { n: 2, timeS: 31, startT: pts[33].t, endT: pts[64].t, estimated: false }],
      points: pts, bestLapS: 31,
    };
    const tm = buildTelemetry(s);
    expect(tm.gSource).toBe('gps');
    expect(tm.hasMotion).toBe(false);
    expect(tm.rows[0].lap).toBeNull();
    expect(tm.rows[1].lap).toBe(1);
    expect(tm.rows[1].lapDistM).toBe(0);
    expect(tm.rows[32].lapDistM).toBeGreaterThan(600);
    expect(tm.rows[33].lap).toBe(2);
    expect(tm.rows[33].lapDistM).toBe(0);
    expect(tm.rows[10].latG).toBeGreaterThan(0.3);
  });
});
