/**
 * Lap timing against a start/finish gate defined at a GPS position and heading.
 * The gate is a line segment perpendicular to the heading. A lap is counted when the
 * vehicle's path between two consecutive valid fixes crosses the gate in the forward direction.
 * Crossing times are linearly interpolated between the two fixes (flagged as estimated).
 */
export interface Gate {
  lat: number; lon: number;
  /** Driving direction across the line (deg, 0 = north). */
  heading: number;
  widthM: number;
  /** Line drawn on the map: count crossings in either direction (the first crossing fixes the direction). */
  anyDirection?: boolean;
}
export interface Lap { n: number; timeS: number; startT: number; endT: number; estimated: boolean }
export type LapEvent =
  | { type: 'start'; t: number }
  | { type: 'lap'; lap: Lap; best: boolean; deltaS: number | null };

const R = 6371008.8;
function toLocal(g: Gate, lat: number, lon: number): [number, number] {
  const x = ((lon - g.lon) * Math.PI / 180) * R * Math.cos((g.lat * Math.PI) / 180);
  const y = ((lat - g.lat) * Math.PI / 180) * R;
  return [x, y];
}

interface Fix { t: number; lat: number; lon: number }

/** Where (and in which direction) the path prev→cur crosses the gate line, if it does. */
export function gateCrossing(g: Gate, prev: Fix, cur: Fix): { t: number; dir: 1 | -1; estimated: boolean } | null {
  const [px, py] = toLocal(g, prev.lat, prev.lon);
  const [x, y] = toLocal(g, cur.lat, cur.lon);
  const h = (g.heading * Math.PI) / 180;
  const fwd: [number, number] = [Math.sin(h), Math.cos(h)]; // heading: 0 = north (+y)
  const perp: [number, number] = [fwd[1], -fwd[0]];
  const d0 = px * fwd[0] + py * fwd[1];
  const d1 = x * fwd[0] + y * fwd[1];
  let dir: 1 | -1;
  if (d0 < 0 && d1 >= 0) dir = 1;
  else if (d0 >= 0 && d1 < 0) dir = -1;
  else return null;
  if (dir === -1 && !g.anyDirection) return null; // must cross forwards
  const f = d0 / (d0 - d1);
  const cx = px + f * (x - px);
  const cy = py + f * (y - py);
  const along = cx * perp[0] + cy * perp[1];
  if (Math.abs(along) > g.widthM / 2) return null; // crossed the line outside the gate
  return { t: prev.t + f * (cur.t - prev.t), dir, estimated: f > 0 && f < 1 };
}

/** Gate from two points drawn on the map (one on each edge of the track). */
export function gateFromEdges(a: { lat: number; lon: number }, b: { lat: number; lon: number }): Gate {
  const lat = (a.lat + b.lat) / 2, lon = (a.lon + b.lon) / 2;
  const k = Math.cos((lat * Math.PI) / 180);
  const dx = (b.lon - a.lon) * k, dy = b.lat - a.lat;
  const widthM = Math.hypot(dx, dy) * (Math.PI / 180) * R;
  const lineBearing = (Math.atan2(dx, dy) * 180) / Math.PI;
  return { lat, lon, heading: (lineBearing + 90 + 360) % 360, widthM: Math.max(8, widthM + 6), anyDirection: true };
}

/**
 * Circuit mode (one start/finish line): a lap is counted each time the line is crossed.
 * Sprint mode (separate finish gate): the clock starts at the start line and stops at the finish line.
 */
export class LapTimer {
  laps: Lap[] = [];
  lapStartT: number | null = null;
  private prev: Fix | null = null;
  private dirStart: 1 | -1 | null = null;
  private dirFinish: 1 | -1 | null = null;
  /** Optional: maps a crossing's distance fraction between two fixes to a time (sensor-fusion dead reckoning). */
  timeRefiner: ((t0: number, t1: number, f: number) => number) | null = null;
  constructor(public gate: Gate, public minLapS = 15, public finish: Gate | null = null) {}

  get best(): Lap | null {
    return this.laps.reduce<Lap | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  }

  private cross(g: Gate, which: 'start' | 'finish', prev: Fix, cur: Fix) {
    const c = gateCrossing(g, prev, cur);
    if (!c) return null;
    if (this.timeRefiner && cur.t > prev.t) {
      const f = (c.t - prev.t) / (cur.t - prev.t);
      const t = this.timeRefiner(prev.t, cur.t, f);
      if (Number.isFinite(t) && t >= prev.t && t <= cur.t) c.t = t;
    }
    const key = which === 'start' ? 'dirStart' : 'dirFinish';
    if (this[key] == null) this[key] = c.dir;
    else if (this[key] !== c.dir) return null; // crossing back the wrong way
    return c;
  }

  private record(t: number, estimated: boolean): LapEvent | null {
    if (this.lapStartT == null) return null;
    const timeS = (t - this.lapStartT) / 1000;
    // Sprints can be short (a 100 m run is a few seconds); circuits use minLapS to ignore GPS jitter at the line.
    if (timeS < (this.finish ? 1 : this.minLapS)) return null;
    const prevBest = this.best;
    const lap: Lap = { n: this.laps.length + 1, timeS, startT: this.lapStartT, endT: t, estimated };
    this.laps.push(lap);
    return { type: 'lap', lap, best: !prevBest || timeS < prevBest.timeS, deltaS: prevBest ? timeS - prevBest.timeS : null };
  }

  push(s: Fix): LapEvent | null {
    const prev = this.prev;
    this.prev = { t: s.t, lat: s.lat, lon: s.lon };
    if (!prev || (s.t - prev.t) / 1000 > 5) return null; // never bridge long gaps
    if (this.finish) {
      // Sprint: finish first (a run that ends exactly at a fix also allows a new start on the same fix).
      const f = this.lapStartT != null ? this.cross(this.finish, 'finish', prev, s) : null;
      if (f) {
        const ev = this.record(f.t, f.estimated);
        if (ev) { this.lapStartT = null; return ev; }
      }
      const st = this.cross(this.gate, 'start', prev, s);
      if (st && this.lapStartT == null) { this.lapStartT = st.t; return { type: 'start', t: st.t }; }
      return null;
    }
    const c = this.cross(this.gate, 'start', prev, s);
    if (!c) return null;
    if (this.lapStartT == null) { this.lapStartT = c.t; return { type: 'start', t: c.t }; }
    const ev = this.record(c.t, c.estimated);
    if (ev) this.lapStartT = c.t;
    return ev;
  }
}

/** m:ss.cc lap time, e.g. 1:23.45 */
export function fmtLapTime(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return '0:00.00';
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
}

/** GPS points belonging to one lap (with one point either side so the line reaches the gate). */
export function lapPoints<P extends { t: number }>(points: P[], lap: { startT: number; endT: number }): P[] {
  let a = points.findIndex((p) => p.t >= lap.startT);
  if (a < 0) return [];
  let b = a;
  while (b < points.length && points[b].t <= lap.endT) b++;
  a = Math.max(0, a - 1);
  b = Math.min(points.length, b + 1);
  return points.slice(a, b);
}
