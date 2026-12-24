/**
 * Track-session telemetry for the export: speed, distance and G-force at every GPS point, plus the
 * phone's motion-sensor stream when it was recorded.
 *
 * G-force comes from the motion sensors when the session has them and the car's forward axis was learned;
 * otherwise it is worked out from the GPS line (longitudinal = change of speed, lateral = speed × turn rate),
 * which is smoother and slower to react but works for every session, including ones recorded before
 * sessions kept motion data.
 */
import type { RunImu, TrackSession } from '../types';
import { angleDiff, bearing, haversine } from './geo';
import { G } from './gforce';

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clampG = (x: number) => Math.max(-3, Math.min(3, x));

export type GSource = 'sensors' | 'gps';
/** One G reading. lon: + accelerating / − braking. lat: + turning right / − turning left. */
export interface GPoint { t: number; lon: number; lat: number }

export interface TelemetryRow {
  t: number;
  lat: number;
  lon: number;
  speed: number; // m/s
  accuracy: number;
  lap: number | null;
  /** Distance from the start of the lap (m), or from the first point outside laps. */
  lapDistM: number;
  sessionDistM: number;
  lonG: number | null;
  latG: number | null;
}

export interface TrackTelemetry {
  rows: TelemetryRow[];
  /** G readings over time (sensor stream averaged to 10 Hz, or one per GPS point). */
  g: GPoint[];
  gSource: GSource;
  /** Motion samples present in the session (even when G falls back to GPS). */
  hasMotion: boolean;
}

function movingAvg(xs: (number | null)[], half: number): (number | null)[] {
  return xs.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(xs.length - 1, i + half); j++) { const v = xs[j]; if (v != null) { s += v; n++; } }
    return n ? s / n : null;
  });
}

function median3(xs: (number | null)[]): (number | null)[] {
  return xs.map((x, i) => {
    const w = [xs[i - 1], x, xs[i + 1]].filter((v): v is number => v != null);
    if (w.length < 3) return x;
    return w.sort((a, b) => a - b)[1];
  });
}

/** G from the GPS line alone. */
export function gpsGSeries(points: { t: number; lat: number; lon: number; speed: number }[]): GPoint[] {
  const n = points.length;
  if (n < 3) return [];
  // Direction of travel at each point, from neighbours that are far enough apart to give a stable bearing.
  const heading: (number | null)[] = points.map((_p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    return haversine(a.lat, a.lon, b.lat, b.lon) > 2 ? bearing(a.lat, a.lon, b.lat, b.lon) : null;
  });
  const lonRaw: (number | null)[] = [], latRaw: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
    const dt = (b.t - a.t) / 1000;
    if (!(dt > 0.05 && dt <= 6)) { lonRaw.push(null); latRaw.push(null); continue; }
    lonRaw.push(clampG((b.speed - a.speed) / dt / G));
    const ha = heading[Math.max(0, i - 1)], hb = heading[Math.min(n - 1, i + 1)];
    latRaw.push(ha != null && hb != null && points[i].speed > 3 ? clampG((points[i].speed * ((angleDiff(hb, ha) * Math.PI) / 180) / dt) / G) : points[i].speed <= 3 ? 0 : null);
  }
  // A median first removes single-fix GPS jumps, then a short average smooths.
  const lon = movingAvg(median3(lonRaw), 1), lat = movingAvg(median3(latRaw), 1);
  const out: GPoint[] = [];
  points.forEach((p, i) => { if (lon[i] != null && lat[i] != null) out.push({ t: p.t, lon: lon[i]!, lat: lat[i]! }); });
  return out;
}

/** G from recorded motion sensors, averaged into 100 ms bins and lightly smoothed. Null without a forward axis. */
export function sensorGSeries(m: RunImu): GPoint[] | null {
  const f = m.forward, up = m.up;
  if (!f || !up || m.t.length < 10) return null;
  const right = cross(f, up);
  const bins = new Map<number, { lon: number; lat: number; n: number }>();
  for (let i = 0; i < m.t.length; i++) {
    const t = m.t0 + m.t[i];
    const h: V3 = [m.hx[i], m.hy[i], m.hz[i]];
    const k = Math.floor(t / 100);
    const b = bins.get(k) ?? { lon: 0, lat: 0, n: 0 };
    b.lon += dot(h, f); b.lat += dot(h, right); b.n++;
    bins.set(k, b);
  }
  const keys = [...bins.keys()].sort((a, b) => a - b);
  const lon = movingAvg(keys.map((k) => bins.get(k)!.lon / bins.get(k)!.n / G), 1);
  const lat = movingAvg(keys.map((k) => bins.get(k)!.lat / bins.get(k)!.n / G), 1);
  return keys.map((k, i) => ({ t: k * 100 + 50, lon: clampG(lon[i]!), lat: clampG(lat[i]!) }));
}

/** Average G in [t − half, t + half] (sorted series). */
export function gAround(series: GPoint[], t: number, half: number): { lon: number; lat: number } | null {
  let lo = 0, hi = series.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (series[mid].t < t - half) lo = mid + 1; else hi = mid; }
  let s1 = 0, s2 = 0, n = 0;
  for (let i = lo; i < series.length && series[i].t <= t + half; i++) { s1 += series[i].lon; s2 += series[i].lat; n++; }
  return n ? { lon: s1 / n, lat: s2 / n } : null;
}

export function lapAt(s: Pick<TrackSession, 'laps'>, t: number): number | null {
  for (const l of s.laps) if (t >= l.startT && t <= l.endT) return l.n;
  return null;
}

export function buildTelemetry(s: TrackSession): TrackTelemetry {
  const sensor = s.imu ? sensorGSeries(s.imu) : null;
  const g = sensor ?? gpsGSeries(s.points);
  const gSource: GSource = sensor ? 'sensors' : 'gps';
  const gByT = new Map(gSource === 'gps' ? g.map((p) => [p.t, p]) : []);
  const rows: TelemetryRow[] = [];
  let sessionDist = 0, lapDist = 0, curLap: number | null | undefined;
  s.points.forEach((p, i) => {
    if (i > 0) { const d = haversine(s.points[i - 1].lat, s.points[i - 1].lon, p.lat, p.lon); sessionDist += d; lapDist += d; }
    const lap = lapAt(s, p.t);
    if (lap !== curLap) { lapDist = 0; curLap = lap; }
    const gp = gSource === 'gps' ? gByT.get(p.t) ?? null : gAround(g, p.t, 250);
    rows.push({ t: p.t, lat: p.lat, lon: p.lon, speed: p.speed, accuracy: p.accuracy, lap, lapDistM: lapDist, sessionDistM: sessionDist, lonG: gp ? gp.lon : null, latG: gp ? gp.lat : null });
  });
  return { rows, g, gSource, hasMotion: !!s.imu && s.imu.t.length > 0 };
}

/** Motion-sensor rows for motion-sensors.csv (raw horizontal acceleration plus car-frame G when known). */
export function motionSensorRows(m: RunImu, refT: number, speedAt?: (t: number) => number | null) {
  const f = m.forward, up = m.up ?? null;
  const right = f && up ? cross(f, up) : null;
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return m.t.map((dt, i) => {
    const t = m.t0 + dt;
    const h: V3 = [m.hx[i], m.hy[i], m.hz[i]];
    const fw = f ? dot(h, f) : null, lt = right ? dot(h, right) : null;
    const v = speedAt?.(t);
    return {
      time_iso: new Date(t).toISOString(), t_rel_s: r3((t - refT) / 1000),
      ax_ms2: m.hx[i], ay_ms2: m.hy[i], az_ms2: m.hz[i],
      forward_ms2: fw == null ? null : r3(fw), lateral_ms2: lt == null ? null : r3(lt),
      longitudinal_g: fw == null ? null : r3(fw / G), lateral_g: lt == null ? null : r3(lt / G),
      total_g: r3(Math.hypot(h[0], h[1], h[2]) / G),
      ...(speedAt ? { speed_kmh: v == null ? null : Math.round(v * 360) / 100 } : {}),
    };
  });
}

/** Linear interpolation of GPS speed at time t (null outside the recording). */
export function speedInterpolator(points: { t: number; speed: number }[]) {
  return (t: number): number | null => {
    if (!points.length || t < points[0].t || t > points[points.length - 1].t) return null;
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid].t <= t) lo = mid; else hi = mid; }
    const a = points[lo], b = points[hi];
    if (b.t === a.t) return a.speed;
    return a.speed + (b.speed - a.speed) * ((t - a.t) / (b.t - a.t));
  };
}
