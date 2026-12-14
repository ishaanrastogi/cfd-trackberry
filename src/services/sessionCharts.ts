/**
 * PNG charts and maps for a track-session export, drawn straight onto a 2D canvas (no map tiles), so they
 * work offline and look the same on every phone. Dark theme to match the app.
 *
 * Files:
 *   charts/speed-by-lap.png      speed over lap distance, every lap overlaid, best lap highlighted
 *   charts/speed-timeline.png    speed over the whole session with lap markers
 *   charts/lap-times.png         lap time per lap, best highlighted
 *   charts/g-force-timeline.png  longitudinal and lateral G over the session (two panels, same scale)
 *   charts/g-g-diagram.png       friction circle: every G reading, with peak values
 *   maps/track-speed-map.png     best lap line coloured by speed, other laps faint
 *   maps/track-g-map.png         best lap line coloured by braking / accelerating
 */
import type { TrackGate, TrackSession } from '../types';
import { buildTelemetry, type TelemetryRow, type TrackTelemetry } from '../utils/trackTelemetry';
import { fmtLapTime } from '../utils/laps';

const W = 1600, H = 1000;
const C = {
  bg: '#0a0a0b', panel: '#161618', grid: '#2a2a2e', axis: '#3f3f46', text: '#f4f4f5', muted: '#a1a1aa', dim: '#71717a',
  best: '#ffffff', other: 'rgba(161,161,170,0.35)', lon: '#338ced', lat: '#e76624', brake: '#eb6263', accel: '#338ced', neutral: '#71717a', gate: '#ffffff', finish: '#ef4444',
};
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const font = (w: number, s: number) => `${w} ${s}px ${FONT}`;
const KMH = 3.6;

type Ctx = CanvasRenderingContext2D;
interface Box { x: number; y: number; w: number; h: number }

/** Same speed scale as the in-app maps: blue (slow) → amber → orange (fast). */
function speedColour(f: number): string {
  const t = Math.min(1, Math.max(0, f));
  const lerp = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const c = t < 0.5 ? lerp([56, 189, 248], [245, 184, 61], t * 2) : lerp([245, 184, 61], [255, 90, 31], (t - 0.5) * 2);
  return `rgb(${c.join(',')})`;
}

/** Braking (red) ← grey → accelerating (blue), saturating at ±maxG. */
function gColour(g: number, maxG: number): string {
  const t = Math.max(-1, Math.min(1, g / Math.max(0.05, maxG)));
  const n = [113, 113, 122], pos = [51, 140, 237], neg = [235, 98, 99];
  const to = t >= 0 ? pos : neg, k = Math.abs(t);
  return `rgb(${n.map((x, i) => Math.round(x + (to[i] - x) * k)).join(',')})`;
}

function gateEnds(g: TrackGate): [[number, number], [number, number]] {
  const h = (g.heading * Math.PI) / 180, half = g.widthM / 2;
  const pe = Math.cos(h), pn = -Math.sin(h);
  const dLat = (m: number) => (m / 6371008.8) * (180 / Math.PI);
  const dLon = (m: number) => dLat(m) / Math.cos((g.lat * Math.PI) / 180);
  return [[g.lon - dLon(pe * half), g.lat - dLat(pn * half)], [g.lon + dLon(pe * half), g.lat + dLat(pn * half)]];
}

function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
}

function newCanvas(w = W, h = H): { canvas: HTMLCanvasElement; ctx: Ctx } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  let ctx: Ctx | null = null;
  try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
  if (!ctx) return null;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx };
}

function header(ctx: Ctx, title: string, sub: string, w = W) {
  ctx.fillStyle = C.text; ctx.font = font(800, 40); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, 56, 80);
  ctx.fillStyle = C.muted; ctx.font = font(500, 24);
  ctx.fillText(sub, 56, 118);
  ctx.fillStyle = C.dim; ctx.font = font(700, 20); ctx.textAlign = 'right';
  ctx.fillText('CFD TRACKBERRY', w - 56, 80);
  ctx.textAlign = 'left';
}

function footnote(ctx: Ctx, text: string, h = H) {
  ctx.fillStyle = C.dim; ctx.font = font(500, 20); ctx.textAlign = 'left';
  ctx.fillText(text, 56, h - 28);
}

interface Axes { X: (x: number) => number; Y: (y: number) => number; box: Box }

/** Recessive grid, axis ticks and labels. Returns the scales. */
function axes(ctx: Ctx, box: Box, x: [number, number], y: [number, number], xLabel: string, yLabel: string, opts: { xFmt?: (v: number) => string; yFmt?: (v: number) => string; zeroLine?: boolean } = {}): Axes {
  const X = (v: number) => box.x + ((v - x[0]) / Math.max(1e-9, x[1] - x[0])) * box.w;
  const Y = (v: number) => box.y + box.h - ((v - y[0]) / Math.max(1e-9, y[1] - y[0])) * box.h;
  ctx.lineWidth = 1;
  ctx.font = font(500, 20);
  const ys = niceStep(y[1] - y[0], 5);
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let v = Math.ceil(y[0] / ys) * ys; v <= y[1] + 1e-9; v += ys) {
    ctx.strokeStyle = opts.zeroLine && Math.abs(v) < 1e-9 ? C.axis : C.grid;
    ctx.lineWidth = opts.zeroLine && Math.abs(v) < 1e-9 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(box.x, Y(v)); ctx.lineTo(box.x + box.w, Y(v)); ctx.stroke();
    ctx.fillStyle = C.muted; ctx.fillText(opts.yFmt ? opts.yFmt(v) : String(+v.toFixed(2)), box.x - 12, Y(v));
  }
  const xs = niceStep(x[1] - x[0], 8);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let v = Math.ceil(x[0] / xs) * xs; v <= x[1] + 1e-9; v += xs) {
    ctx.fillStyle = C.muted; ctx.fillText(opts.xFmt ? opts.xFmt(v) : String(+v.toFixed(2)), X(v), box.y + box.h + 12);
  }
  ctx.strokeStyle = C.axis; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(box.x, box.y + box.h); ctx.lineTo(box.x + box.w, box.y + box.h); ctx.stroke();
  ctx.fillStyle = C.dim; ctx.font = font(600, 20);
  ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  ctx.fillText(xLabel, box.x + box.w, box.y + box.h + 42);
  ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText(yLabel, box.x, box.y - 12);
  ctx.textBaseline = 'alphabetic';
  return { X, Y, box };
}

function polyline(ctx: Ctx, pts: [number, number][], colour: string, width: number) {
  if (pts.length < 2) return;
  ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function legend(ctx: Ctx, items: { colour: string; label: string; width?: number }[], x: number, y: number) {
  ctx.font = font(600, 22); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  let cx = x;
  for (const it of items) {
    ctx.strokeStyle = it.colour; ctx.lineWidth = it.width ?? 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx + 36, y); ctx.stroke();
    ctx.fillStyle = C.text; ctx.fillText(it.label, cx + 48, y);
    cx += 48 + ctx.measureText(it.label).width + 40;
  }
  ctx.textBaseline = 'alphabetic';
}

/** Splits telemetry rows by lap number (rows outside laps are dropped). */
function rowsByLap(rows: TelemetryRow[]): Map<number, TelemetryRow[]> {
  const m = new Map<number, TelemetryRow[]>();
  for (const r of rows) if (r.lap != null) { const a = m.get(r.lap) ?? []; a.push(r); m.set(r.lap, a); }
  return m;
}

const bestLapOf = (s: TrackSession) => s.laps.reduce<TrackSession['laps'][number] | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);

/** Places short labels next to points without overlapping each other or earlier text. */
class Labels {
  private taken: Box[] = [];
  constructor(private ctx: Ctx, private bounds: Box) {}
  reserve(b: Box) { this.taken.push(b); }
  private free(b: Box) {
    const B = this.bounds;
    if (b.x < B.x || b.y < B.y || b.x + b.w > B.x + B.w || b.y + b.h > B.y + B.h) return false;
    return !this.taken.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
  }
  /** Draw `text` near (x, y), trying above, below, right, left, then further out. */
  place(text: string, x: number, y: number, f = font(700, 22)) {
    const ctx = this.ctx;
    ctx.font = f;
    const w = ctx.measureText(text).width + 8, h = 28, gap = 16;
    const tries: [number, number][] = [];
    for (const k of [1, 2, 3]) tries.push([x - w / 2, y - gap * k - h], [x - w / 2, y + gap * k], [x + gap * k, y - h / 2], [x - gap * k - w, y - h / 2]);
    const spot = tries.map(([bx, by]) => ({ x: bx, y: by, w, h })).find((b) => this.free(b)) ?? { x: Math.min(Math.max(this.bounds.x, x - w / 2), this.bounds.x + this.bounds.w - w), y: y - gap - h, w, h };
    this.taken.push(spot);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 6; ctx.strokeStyle = C.bg; ctx.lineJoin = 'round';
    ctx.strokeText(text, spot.x + 4, spot.y + h / 2);
    ctx.fillStyle = C.text; ctx.fillText(text, spot.x + 4, spot.y + h / 2);
    ctx.textBaseline = 'alphabetic';
  }
}

// ---------------- Individual pictures ----------------

function speedByLap(s: TrackSession, tm: TrackTelemetry, sub: string): HTMLCanvasElement | null {
  const by = rowsByLap(tm.rows);
  const best = bestLapOf(s);
  if (!best || !by.size) return null;
  const c = newCanvas(); if (!c) return null;
  const { ctx, canvas } = c;
  header(ctx, `Speed by ${s.finish ? 'run' : 'lap'}`, sub);
  const maxD = Math.max(...[...by.values()].map((r) => r[r.length - 1].lapDistM), 1);
  const maxV = Math.max(...tm.rows.map((r) => r.speed * KMH), 10);
  const a = axes(ctx, { x: 130, y: 220, w: W - 200, h: H - 360 }, [0, maxD], [0, Math.ceil(maxV / 20) * 20], 'distance into the lap (m)', 'km/h', { xFmt: (v) => String(Math.round(v)) });
  for (const [n, rows] of by) if (n !== best.n) polyline(ctx, rows.map((r) => [a.X(r.lapDistM), a.Y(r.speed * KMH)]), C.other, 2);
  const br = by.get(best.n) ?? [];
  polyline(ctx, br.map((r) => [a.X(r.lapDistM), a.Y(r.speed * KMH)]), C.best, 4);
  // Label the best lap's top speed.
  const top = br.reduce<TelemetryRow | null>((m, r) => (!m || r.speed > m.speed ? r : m), null);
  if (top) {
    ctx.fillStyle = C.text; ctx.font = font(700, 22); ctx.textAlign = 'center';
    ctx.beginPath(); ctx.arc(a.X(top.lapDistM), a.Y(top.speed * KMH), 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`${Math.round(top.speed * KMH)} km/h`, a.X(top.lapDistM), a.Y(top.speed * KMH) - 18);
  }
  legend(ctx, [{ colour: C.best, label: `Best: ${s.finish ? 'run' : 'lap'} ${best.n}, ${fmtLapTime(best.timeS)}`, width: 5 }, ...(by.size > 1 ? [{ colour: C.other, label: `Other ${s.finish ? 'runs' : 'laps'} (${by.size - 1})`, width: 4 }] : [])], 130, 170);
  footnote(ctx, 'Phone GPS speed. Approximate.');
  return canvas;
}

function speedTimeline(s: TrackSession, tm: TrackTelemetry, sub: string): HTMLCanvasElement | null {
  if (tm.rows.length < 2) return null;
  const c = newCanvas(); if (!c) return null;
  const { ctx, canvas } = c;
  header(ctx, 'Speed over the session', sub);
  const t0 = tm.rows[0].t, t1 = tm.rows[tm.rows.length - 1].t;
  const span = (t1 - t0) / 60000;
  const maxV = Math.max(...tm.rows.map((r) => r.speed * KMH), 10);
  const a = axes(ctx, { x: 130, y: 200, w: W - 200, h: H - 340 }, [0, Math.max(span, 0.1)], [0, Math.ceil(maxV / 20) * 20], 'minutes', 'km/h', { xFmt: (v) => String(+v.toFixed(1)) });
  // Lap boundaries
  ctx.setLineDash([6, 8]); ctx.strokeStyle = C.axis; ctx.lineWidth = 1;
  ctx.font = font(600, 18); ctx.fillStyle = C.dim; ctx.textAlign = 'left';
  s.laps.forEach((l) => {
    const x = a.X((l.startT - t0) / 60000);
    ctx.beginPath(); ctx.moveTo(x, a.box.y); ctx.lineTo(x, a.box.y + a.box.h); ctx.stroke();
    if (s.laps.length <= 30) ctx.fillText(`L${l.n}`, x + 4, a.box.y + 18);
  });
  ctx.setLineDash([]);
  polyline(ctx, tm.rows.map((r) => [a.X((r.t - t0) / 60000), a.Y(r.speed * KMH)]), C.lon, 3);
  footnote(ctx, 'Dashed lines mark where each lap starts. Phone GPS speed, approximate.');
  return canvas;
}

function lapTimes(s: TrackSession, sub: string): HTMLCanvasElement | null {
  if (!s.laps.length) return null;
  const c = newCanvas(); if (!c) return null;
  const { ctx, canvas } = c;
  const best = bestLapOf(s)!;
  header(ctx, s.finish ? 'Run times' : 'Lap times', sub);
  const max = Math.max(...s.laps.map((l) => l.timeS));
  const min = Math.min(...s.laps.map((l) => l.timeS));
  const lo = Math.max(0, Math.floor((min - (max - min) * 0.5 - 1) / 5) * 5);
  const a = axes(ctx, { x: 130, y: 200, w: W - 200, h: H - 340 }, [0.5, s.laps.length + 0.5], [lo, Math.ceil(max / 5) * 5 + 5], s.finish ? 'run' : 'lap', 'seconds', { xFmt: (v) => (Number.isInteger(v) ? String(v) : '') });
  const bw = Math.max(4, Math.min(60, a.box.w / s.laps.length - 2));
  s.laps.forEach((l) => {
    const x = a.X(l.n) - bw / 2, y = a.Y(l.timeS), h = a.box.y + a.box.h - y;
    ctx.fillStyle = l.n === best.n ? C.best : C.lon;
    ctx.beginPath();
    const r = Math.min(4, bw / 2);
    ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.lineTo(x + bw - r, y); ctx.arcTo(x + bw, y, x + bw, y + r, r); ctx.lineTo(x + bw, y + h); ctx.closePath();
    ctx.fill();
  });
  ctx.fillStyle = C.text; ctx.font = font(700, 22); ctx.textAlign = 'center';
  ctx.fillText(`Best ${fmtLapTime(best.timeS)}`, a.X(best.n), a.Y(best.timeS) - 14);
  footnote(ctx, `White bar = best. The axis starts at ${lo} s so the differences are visible.`);
  return canvas;
}

function gTimeline(tm: TrackTelemetry, sub: string): HTMLCanvasElement | null {
  if (tm.g.length < 3) return null;
  const c = newCanvas(); if (!c) return null;
  const { ctx, canvas } = c;
  header(ctx, 'G-force over the session', sub);
  const t0 = tm.g[0].t, t1 = tm.g[tm.g.length - 1].t;
  const span = Math.max(0.1, (t1 - t0) / 60000);
  // Scale to the 99.5th percentile so a single GPS glitch doesn't flatten everything; spikes are clipped.
  const mags = tm.g.map((p) => Math.max(Math.abs(p.lon), Math.abs(p.lat))).sort((a, b) => a - b);
  const lim = Math.max(0.5, Math.ceil(mags[Math.floor((mags.length - 1) * 0.995)] * 1.1 * 4) / 4);
  const clipped = (a: Axes, f: () => void) => { ctx.save(); ctx.beginPath(); ctx.rect(a.box.x, a.box.y - 4, a.box.w, a.box.h + 8); ctx.clip(); f(); ctx.restore(); };
  const fmt = (v: number) => `${v > 0 ? '+' : ''}${+v.toFixed(2)}`;
  const top = axes(ctx, { x: 130, y: 200, w: W - 200, h: 300 }, [0, span], [-lim, lim], '', 'Longitudinal g   (+ accelerating, − braking)', { yFmt: fmt, xFmt: () => '', zeroLine: true });
  clipped(top, () => polyline(ctx, tm.g.map((p) => [top.X((p.t - t0) / 60000), top.Y(p.lon)]), C.lon, 2));
  const bot = axes(ctx, { x: 130, y: 590, w: W - 200, h: 300 }, [0, span], [-lim, lim], 'minutes', 'Lateral g   (+ turning right, − turning left)', { yFmt: fmt, xFmt: (v) => String(+v.toFixed(1)), zeroLine: true });
  clipped(bot, () => polyline(ctx, tm.g.map((p) => [bot.X((p.t - t0) / 60000), bot.Y(p.lat)]), C.lat, 2));
  footnote(ctx, tm.gSource === 'sensors' ? 'From the phone motion sensors (10 Hz), approximate.' : 'Worked out from GPS speed and direction (1 reading per GPS fix), approximate.');
  return canvas;
}

function ggDiagram(tm: TrackTelemetry, sub: string): HTMLCanvasElement | null {
  if (tm.g.length < 3) return null;
  const c = newCanvas(1200, 1300); if (!c) return null;
  const { ctx, canvas } = c;
  header(ctx, 'G-G diagram (friction circle)', sub, 1200);
  const lim = Math.max(0.5, Math.ceil(Math.max(...tm.g.map((p) => Math.hypot(p.lon, p.lat))) * 4) / 4);
  const cx = 600, cy = 700, R = 460;
  const P = (lat: number, lon: number): [number, number] => [cx + (lat / lim) * R, cy - (lon / lim) * R];
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.font = font(500, 20); ctx.fillStyle = C.muted; ctx.textAlign = 'left';
  const ringStep = lim <= 1 ? 0.25 : 0.5;
  for (let r = ringStep; r <= lim + 1e-9; r += ringStep) {
    ctx.beginPath(); ctx.arc(cx, cy, (r / lim) * R, 0, Math.PI * 2); ctx.stroke();
    ctx.fillText(`${+r.toFixed(2)} g`, cx + (r / lim) * R * Math.SQRT1_2 + 6, cy - (r / lim) * R * Math.SQRT1_2 - 6);
  }
  ctx.strokeStyle = C.axis; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
  const lab = new Labels(ctx, { x: 20, y: 140, w: 1160, h: 1110 });
  ctx.fillStyle = C.muted; ctx.font = font(700, 22);
  const axisWord = (text: string, x: number, y: number, align: CanvasTextAlign) => {
    ctx.textAlign = align; ctx.fillText(text, x, y);
    const w = ctx.measureText(text).width;
    lab.reserve({ x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: y - 24, w, h: 30 });
  };
  axisWord('ACCELERATING', cx, cy - R - 16, 'center'); axisWord('BRAKING', cx, cy + R + 34, 'center');
  axisWord('LEFT', cx - R - 12, cy - 12, 'right'); axisWord('RIGHT', cx + R + 12, cy - 12, 'left');
  ctx.fillStyle = 'rgba(51,140,237,0.35)';
  for (const p of tm.g) { const [x, y] = P(p.lat, p.lon); ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
  // Peaks
  const pick = (f: (p: { lon: number; lat: number }) => number) => tm.g.reduce((m, p) => (f(p) > f(m) ? p : m));
  const peaks: [{ lon: number; lat: number }, string][] = [];
  const pa = pick((p) => p.lon), pb = pick((p) => -p.lon), pl = pick((p) => -p.lat), pr = pick((p) => p.lat);
  if (pa.lon > 0.1) peaks.push([pa, `Accel ${pa.lon.toFixed(2)} g`]);
  if (pb.lon < -0.1) peaks.push([pb, `Braking ${Math.abs(pb.lon).toFixed(2)} g`]);
  if (pl.lat < -0.1) peaks.push([pl, `Left ${Math.abs(pl.lat).toFixed(2)} g`]);
  if (pr.lat > 0.1) peaks.push([pr, `Right ${pr.lat.toFixed(2)} g`]);
  for (const [p] of peaks) {
    const [x, y] = P(p.lat, p.lon);
    ctx.fillStyle = C.best; ctx.strokeStyle = C.bg; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    lab.reserve({ x: x - 9, y: y - 9, w: 18, h: 18 });
  }
  for (const [p, text] of peaks) { const [x, y] = P(p.lat, p.lon); lab.place(text, x, y); }
  footnote(ctx, tm.gSource === 'sensors' ? 'Each dot = 0.1 s of motion-sensor data. Approximate.' : 'Each dot = one GPS fix (G worked out from GPS). Approximate.', 1300);
  return canvas;
}

function trackMap(s: TrackSession, tm: TrackTelemetry, sub: string, mode: 'speed' | 'g'): HTMLCanvasElement | null {
  if (tm.rows.length < 2) return null;
  const c = newCanvas(1400, 1400); if (!c) return null;
  const { ctx, canvas } = c;
  const best = bestLapOf(s);
  const by = rowsByLap(tm.rows);
  const line = best ? by.get(best.n) ?? tm.rows : tm.rows;
  header(ctx, mode === 'speed' ? 'Track map: speed' : 'Track map: braking & acceleration', `${sub}${best ? `  ·  ${s.finish ? 'run' : 'lap'} ${best.n}, the best one (${fmtLapTime(best.timeS)})` : ''}`, 1400);
  const ends = [s.gate, s.finish].filter((g): g is TrackGate => !!g).flatMap(gateEnds);
  const all = [...tm.rows.map((r) => [r.lon, r.lat]), ...ends];
  const lat0 = all.reduce((a, p) => a + p[1], 0) / all.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = all.map((p) => p[0] * k), ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const box = { x: 90, y: 180, w: 1220, h: 1040 };
  const sc = Math.min(box.w / Math.max(maxX - minX, 1e-9), box.h / Math.max(maxY - minY, 1e-9));
  const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
  const P = (lon: number, lat: number): [number, number] => [ox + (lon * k - minX) * sc, oy + (maxY - lat) * sc];

  // Every other lap, faint
  for (const [n, rows] of by) if (!best || n !== best.n) polyline(ctx, rows.map((r) => P(r.lon, r.lat)), 'rgba(255,255,255,0.10)', 4);
  polyline(ctx, line.map((r) => P(r.lon, r.lat)), '#000', 16);
  const vs = line.map((r) => r.speed);
  const minV = Math.min(...vs), maxV = Math.max(...vs), spanV = Math.max(0.5, maxV - minV);
  const gs = line.map((r) => r.lonG ?? 0);
  const maxG = Math.max(0.2, ...gs.map(Math.abs));
  ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    ctx.strokeStyle = mode === 'speed' ? speedColour(((a.speed + b.speed) / 2 - minV) / spanV) : gColour(((a.lonG ?? 0) + (b.lonG ?? 0)) / 2, maxG);
    ctx.beginPath(); ctx.moveTo(...P(a.lon, a.lat)); ctx.lineTo(...P(b.lon, b.lat)); ctx.stroke();
  }
  const lab = new Labels(ctx, { x: 20, y: 140, w: 1360, h: 1120 });
  // Start / finish lines
  const gateLine = (g: TrackGate, colour: string) => {
    const [e1, e2] = gateEnds(g);
    const a = P(e1[0], e1[1]), b = P(e2[0], e2[1]);
    ctx.strokeStyle = '#000'; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    ctx.strokeStyle = colour; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    lab.reserve({ x: Math.min(a[0], b[0]) - 8, y: Math.min(a[1], b[1]) - 8, w: Math.abs(a[0] - b[0]) + 16, h: Math.abs(a[1] - b[1]) + 16 });
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  };
  const gates: [readonly [number, number], string][] = [[gateLine(s.gate, C.gate), s.finish ? 'START' : 'START / FINISH']];
  if (s.finish) gates.push([gateLine(s.finish, C.finish), 'FINISH']);
  // Top-speed and hardest-braking markers
  const topR = line.reduce((m, r) => (r.speed > m.speed ? r : m));
  const brakeR = line.reduce((m, r) => ((r.lonG ?? 0) < (m.lonG ?? 0) ? r : m));
  const marker = (r: TelemetryRow, text: string) => {
    const [x, y] = P(r.lon, r.lat);
    ctx.fillStyle = C.best; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    lab.reserve({ x: x - 11, y: y - 11, w: 22, h: 22 });
    return () => lab.place(text, x, y);
  };
  const later: (() => void)[] = [];
  if (mode === 'speed') later.push(marker(topR, `Top ${Math.round(topR.speed * KMH)} km/h`));
  else if ((brakeR.lonG ?? 0) < -0.05) later.push(marker(brakeR, `Hardest braking ${Math.abs(brakeR.lonG!).toFixed(2)} g`));
  for (const [[x, y], text] of gates) lab.place(text, x, y, font(800, 22));
  later.forEach((f) => f());

  // Colour key
  const kx = 90, ky = 1290, kw = 520, kh = 18;
  for (let i = 0; i < kw; i++) {
    const f = i / (kw - 1);
    ctx.fillStyle = mode === 'speed' ? speedColour(f) : gColour((f * 2 - 1) * maxG, maxG);
    ctx.fillRect(kx + i, ky, 1, kh);
  }
  ctx.fillStyle = C.muted; ctx.font = font(600, 20); ctx.textBaseline = 'top';
  ctx.textAlign = 'left'; ctx.fillText(mode === 'speed' ? `${Math.round(minV * KMH)} km/h` : `braking ${maxG.toFixed(2)} g`, kx, ky + kh + 8);
  ctx.textAlign = 'right'; ctx.fillText(mode === 'speed' ? `${Math.round(maxV * KMH)} km/h` : `accelerating ${maxG.toFixed(2)} g`, kx + kw, ky + kh + 8);
  if (mode === 'g') { ctx.textAlign = 'center'; ctx.fillText('coasting', kx + kw / 2, ky + kh + 8); }
  // Scale bar + north arrow
  const mPerPx = ((1 / sc) * Math.PI / 180) * 6371008.8;
  const barM = niceStep(mPerPx * 240, 1);
  const barPx = barM / mPerPx;
  ctx.strokeStyle = C.muted; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(1310 - barPx, ky + 9); ctx.lineTo(1310, ky + 9); ctx.moveTo(1310 - barPx, ky); ctx.lineTo(1310 - barPx, ky + 18); ctx.moveTo(1310, ky); ctx.lineTo(1310, ky + 18); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillText(barM >= 1000 ? `${barM / 1000} km` : `${barM} m`, 1310 - barPx / 2, ky + 26);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.muted; ctx.beginPath(); ctx.moveTo(1300, 190); ctx.lineTo(1288, 226); ctx.lineTo(1312, 226); ctx.closePath(); ctx.fill();
  ctx.font = font(800, 20); ctx.textAlign = 'center'; ctx.fillText('N', 1300, 250);
  return canvas;
}

// ---------------- Public ----------------

function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(async (b) => { resolve(b ? new Uint8Array(await b.arrayBuffer()) : null); }, 'image/png');
    } catch { resolve(null); }
  });
}

/** All PNGs for one track session, keyed by path inside the session folder. Empty where canvas is unavailable. */
export async function trackSessionPngs(s: TrackSession, tm: TrackTelemetry = buildTelemetry(s)): Promise<Record<string, Uint8Array>> {
  const date = new Date(s.startedAt).toLocaleString();
  const sub = `${date}  ·  ${s.laps.length} ${s.finish ? 'run' : 'lap'}${s.laps.length === 1 ? '' : 's'}`;
  const gSub = `${sub}  ·  G from ${tm.gSource === 'sensors' ? 'motion sensors' : 'GPS'}`;
  const jobs: [string, () => HTMLCanvasElement | null][] = [
    ['charts/speed-by-lap.png', () => speedByLap(s, tm, sub)],
    ['charts/speed-timeline.png', () => speedTimeline(s, tm, sub)],
    ['charts/lap-times.png', () => lapTimes(s, sub)],
    ['charts/g-force-timeline.png', () => gTimeline(tm, gSub)],
    ['charts/g-g-diagram.png', () => ggDiagram(tm, gSub)],
    ['maps/track-speed-map.png', () => trackMap(s, tm, sub, 'speed')],
    ['maps/track-g-map.png', () => trackMap(s, tm, gSub, 'g')],
  ];
  const out: Record<string, Uint8Array> = {};
  for (const [name, draw] of jobs) {
    let canvas: HTMLCanvasElement | null = null;
    try { canvas = draw(); } catch { canvas = null; }
    if (!canvas) continue;
    const png = await toPng(canvas);
    if (png) out[name] = png;
    await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
  }
  return out;
}
