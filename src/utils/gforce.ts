import { angleDiff } from './geo';

export const G = 9.80665;

/**
 * G-force derived from consecutive GPS samples (no phone mounting needed):
 *  - longitudinal = dv/dt  (positive = accelerating, negative = braking)
 *  - lateral      = v · dψ/dt (positive = turning right)
 * Accuracy is limited by the GPS update rate; values are approximate.
 */
export function gpsG(
  prev: { t: number; speed: number; heading: number | null },
  cur: { t: number; speed: number; heading: number | null },
): { lon: number; lat: number } | null {
  const dt = (cur.t - prev.t) / 1000;
  if (!(dt > 0.05 && dt <= 3)) return null;
  const lon = (cur.speed - prev.speed) / dt / G;
  let lat = 0;
  if (prev.heading != null && cur.heading != null && cur.speed > 3) {
    const dPsi = (angleDiff(cur.heading, prev.heading) * Math.PI) / 180;
    lat = ((cur.speed + prev.speed) / 2) * (dPsi / dt) / G;
  }
  // Clamp obviously impossible spikes from GPS glitches (road cars rarely exceed ~1.5 g).
  const clamp = (x: number) => Math.max(-3, Math.min(3, x));
  return { lon: clamp(lon), lat: clamp(lat) };
}

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Sensor G-meter calibration. `gravity` is the averaged accelerationIncludingGravity measured
 * while stationary with the phone in its mount. Horizontal acceleration is projected onto the
 * plane perpendicular to gravity; the lateral axis is the phone's x-axis projected into that plane.
 * Assumes the phone faces the driver (screen towards the cabin).
 */
export interface SensorCalibration { gravity: V3; latAxis: V3; lonAxis: V3 }

export function calibrate(gravity: V3): SensorCalibration | null {
  const gN = norm(gravity);
  if (gN < 5) return null;
  const up = scale(gravity, 1 / gN);
  const x: V3 = [1, 0, 0];
  let lat = sub(x, scale(up, dot(x, up)));
  if (norm(lat) < 0.2) lat = sub([0, 1, 0], scale(up, up[1]));
  lat = scale(lat, 1 / norm(lat));
  const lon = cross(up, lat); // forward (out of the back of the phone, towards the windscreen)
  return { gravity, latAxis: lat, lonAxis: scale(lon, -1) };
}

export function sensorG(aig: V3, cal: SensorCalibration): { lon: number; lat: number } {
  const a = sub(aig, cal.gravity);
  return { lon: dot(a, cal.lonAxis) / G, lat: dot(a, cal.latAxis) / G };
}
