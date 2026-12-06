/**
 * Lap timing against a start/finish gate defined at a GPS position and heading.
 * The gate is a line segment perpendicular to the heading. A lap is counted when the
 * vehicle's path between two consecutive valid fixes crosses the gate in the forward direction.
 * Crossing times are linearly interpolated between the two fixes (flagged as estimated).
 */
export interface Gate { lat: number; lon: number; heading: number; widthM: number }
export interface Lap { n: number; timeS: number; startT: number; endT: number; estimated: boolean }
export type LapEvent = { type: 'start'; t: number } | { type: 'lap'; lap: Lap; best: boolean; deltaS: number | null };

const R = 6371008.8;
function toLocal(g: Gate, lat: number, lon: number): [number, number] {
  const x = ((lon - g.lon) * Math.PI / 180) * R * Math.cos((g.lat * Math.PI) / 180);
  const y = ((lat - g.lat) * Math.PI / 180) * R;
  return [x, y];
}

export class LapTimer {
  laps: Lap[] = [];
  lapStartT: number | null = null;
  private prev: { t: number; x: number; y: number } | null = null;
  constructor(public gate: Gate, public minLapS = 15) {}

  get best(): Lap | null {
    return this.laps.reduce<Lap | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  }

  push(s: { t: number; lat: number; lon: number }): LapEvent | null {
    const [x, y] = toLocal(this.gate, s.lat, s.lon);
    const prev = this.prev;
    this.prev = { t: s.t, x, y };
    if (!prev || (s.t - prev.t) / 1000 > 5) return null; // never bridge long gaps
    const h = (this.gate.heading * Math.PI) / 180;
    const fwd: [number, number] = [Math.sin(h), Math.cos(h)]; // heading: 0 = north (+y)
    const perp: [number, number] = [fwd[1], -fwd[0]];
    // Signed distance along the forward axis (gate line is where this is 0).
    const d0 = prev.x * fwd[0] + prev.y * fwd[1];
    const d1 = x * fwd[0] + y * fwd[1];
    if (!(d0 < 0 && d1 >= 0)) return null; // must cross forwards
    const f = d0 / (d0 - d1);
    const cx = prev.x + f * (x - prev.x);
    const cy = prev.y + f * (y - prev.y);
    const along = cx * perp[0] + cy * perp[1];
    if (Math.abs(along) > this.gate.widthM / 2) return null; // crossed the line outside the gate
    const t = prev.t + f * (s.t - prev.t);
    if (this.lapStartT == null) { this.lapStartT = t; return { type: 'start', t }; }
    const timeS = (t - this.lapStartT) / 1000;
    if (timeS < this.minLapS) return null;
    const prevBest = this.best;
    const lap: Lap = { n: this.laps.length + 1, timeS, startT: this.lapStartT, endT: t, estimated: f > 0 && f < 1 };
    this.laps.push(lap);
    this.lapStartT = t;
    return { type: 'lap', lap, best: !prevBest || timeS < prevBest.timeS, deltaS: prevBest ? timeS - prevBest.timeS : null };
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
