/**
 * "Long picture" share image: a tall PNG drawn straight onto a 2D canvas (no map tiles, no DOM capture),
 * so it renders the same on every browser, offline too, and is ready before the share sheet opens.
 */
import { gateEnds, type GateLine } from '../components/RouteMap';

export interface LongStat { label: string; value: string; unit?: string }
export interface LongRow { left: string; right: string; note?: string; highlight?: boolean }
export interface LongRoutePoint { lat: number; lon: number; speed: number; segment?: number; gapFill?: string }
export interface LongImageSpec {
  kind: string; // e.g. "TRACK SESSION"
  title: string;
  subtitle: string; // date / time
  hero?: { label: string; value: string; unit?: string };
  stats: LongStat[];
  route?: { points: LongRoutePoint[]; background?: { lat: number; lon: number }[]; gate?: GateLine | null; finish?: GateLine | null; caption?: string };
  chart?: { title: string; points: { x: number; y: number }[]; xLabel: string; yLabel: string };
  table?: { title: string; rows: LongRow[] };
  footnote?: string;
}

const W = 1080;
const PAD = 56;
const INNER = W - PAD * 2;
const C = {
  bg: '#0a0a0b', panel: '#161618', line: '#2a2a2e', text: '#f4f4f5', muted: '#a1a1aa', dim: '#71717a',
  silver: '#d4d4d8', best: '#ffffff', finish: '#ef4444',
};
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;

/** Same speed scale as the in-app maps: blue (slow) → amber → orange (fast). */
function speedColour(f: number): string {
  const t = Math.min(1, Math.max(0, f));
  const lerp = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const c = t < 0.5 ? lerp([56, 189, 248], [245, 184, 61], t * 2) : lerp([245, 184, 61], [255, 90, 31], (t - 0.5) * 2);
  return `rgb(${c.join(',')})`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx: CanvasRenderingContext2D, y: number, h: number) {
  roundRect(ctx, PAD, y, INNER, h, 28);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `${import.meta.env.BASE_URL}logo-256.png`;
    window.setTimeout(() => resolve(img.complete && img.naturalWidth ? img : null), 3000);
  });
}

function sectionTitle(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.fillStyle = C.muted;
  ctx.font = font(800, 24);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text.toUpperCase().split('').join(' '), x, y);
}

function drawRoute(ctx: CanvasRenderingContext2D, spec: NonNullable<LongImageSpec['route']>, y: number, h: number) {
  const pts = spec.points;
  const ends = [spec.gate, spec.finish].filter((g): g is GateLine => !!g).flatMap((g) => gateEnds(g));
  const all = [...pts.map((p) => [p.lon, p.lat]), ...(spec.background ?? []).map((p) => [p.lon, p.lat]), ...ends];
  const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = all.map((p) => p[0] * k), ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const boxX = PAD + 40, boxY = y + 70, boxW = INNER - 80, boxH = h - 150;
  const sc = Math.min(boxW / Math.max(maxX - minX, 1e-9), boxH / Math.max(maxY - minY, 1e-9));
  const ox = boxX + (boxW - (maxX - minX) * sc) / 2, oy = boxY + (boxH - (maxY - minY) * sc) / 2;
  const P = (lon: number, lat: number): [number, number] => [ox + (lon * k - minX) * sc, oy + (maxY - lat) * sc];

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (spec.background && spec.background.length > 1) {
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    spec.background.forEach((p, i) => { const [a, b] = P(p.lon, p.lat); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); });
    ctx.stroke();
  }
  const maxV = Math.max(1, ...pts.map((p) => p.speed));
  const minV = spec.gate ? Math.min(...pts.map((p) => p.speed)) : 0;
  const span = Math.max(0.5, maxV - minV);
  // Estimated stretches (app was in the background): dashed grey.
  ctx.save();
  ctx.strokeStyle = C.muted;
  ctx.lineWidth = 5;
  ctx.setLineDash([14, 12]);
  for (let i = 1; i < pts.length; i++) {
    if (!pts[i].gapFill) continue;
    ctx.beginPath();
    ctx.moveTo(...P(pts[i - 1].lon, pts[i - 1].lat));
    ctx.lineTo(...P(pts[i].lon, pts[i].lat));
    ctx.stroke();
  }
  ctx.restore();
  // Dark casing under the coloured line so it reads on the dark panel.
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 14;
  ctx.beginPath();
  pts.forEach((p, i) => {
    const [a, b] = P(p.lon, p.lat);
    if (i && (pts[i - 1].segment ?? 0) === (p.segment ?? 0)) ctx.lineTo(a, b); else ctx.moveTo(a, b);
  });
  ctx.stroke();
  ctx.lineWidth = 8;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a.segment ?? 0) !== (b.segment ?? 0)) continue;
    ctx.strokeStyle = speedColour(((a.speed + b.speed) / 2 - minV) / span);
    ctx.beginPath();
    ctx.moveTo(...P(a.lon, a.lat));
    ctx.lineTo(...P(b.lon, b.lat));
    ctx.stroke();
  }

  const gateLine = (g: GateLine, colour: string, dashed: boolean, label: string) => {
    const [e1, e2] = gateEnds(g);
    const a = P(e1[0], e1[1]), b = P(e2[0], e2[1]);
    // Keep short lines visible on a big map.
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const half = Math.max(len, 46) / 2;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    const p1: [number, number] = [mx - ux * half, my - uy * half], p2: [number, number] = [mx + ux * half, my + uy * half];
    ctx.setLineDash([]);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(...p2); ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 9;
    ctx.setLineDash(dashed ? [10, 10] : []);
    ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(...p2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = font(900, 22);
    const tw = ctx.measureText(label).width + 22;
    const lx = Math.min(Math.max(mx - tw / 2, PAD + 12), PAD + INNER - tw - 12), ly = Math.max(my - 62, y + 64);
    roundRect(ctx, lx, ly, tw, 38, 10);
    ctx.fillStyle = colour === C.finish ? C.finish : '#fff';
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = colour === C.finish ? '#fff' : '#000';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + 11, ly + 20);
    ctx.textBaseline = 'alphabetic';
  };

  if (spec.gate) gateLine(spec.gate, '#ffffff', true, spec.finish ? 'START' : 'S/F');
  if (spec.finish) gateLine(spec.finish, C.finish, false, 'FINISH');
  if (!spec.gate && pts.length > 1) {
    const dot = (p: LongRoutePoint, col: string) => { const [a, b] = P(p.lon, p.lat); ctx.beginPath(); ctx.arc(a, b, 13, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.stroke(); };
    dot(pts[0], '#2dd4a3');
    dot(pts[pts.length - 1], '#f87171');
  }

  // Legend
  const ly = y + h - 46;
  ctx.font = font(700, 22);
  ctx.fillStyle = C.muted;
  ctx.fillText('Slow', PAD + 36, ly + 8);
  const gx = PAD + 100, gw = 220;
  const grad = ctx.createLinearGradient(gx, 0, gx + gw, 0);
  [0, 0.5, 1].forEach((t) => grad.addColorStop(t, speedColour(t)));
  roundRect(ctx, gx, ly - 6, gw, 14, 7);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.fillStyle = C.muted;
  ctx.fillText('Fast', gx + gw + 14, ly + 8);
  if (spec.caption) {
    ctx.textAlign = 'right';
    ctx.fillStyle = C.dim;
    ctx.fillText(fit(ctx, spec.caption, INNER - 420), PAD + INNER - 36, ly + 8);
    ctx.textAlign = 'left';
  }
}

function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

function drawChart(ctx: CanvasRenderingContext2D, spec: NonNullable<LongImageSpec['chart']>, y: number, h: number) {
  let pts = spec.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length > 700) { const s = Math.ceil(pts.length / 700); pts = pts.filter((_, i) => i % s === 0); }
  const x0 = PAD + 96, x1 = PAD + INNER - 36, y0 = y + 100, y1 = y + h - 76;
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
  const maxY = Math.max(1, ...pts.map((p) => p.y));
  const step = niceStep(maxY, 4);
  const top = Math.ceil(maxY / step) * step;
  const X = (x: number) => x0 + ((x - minX) / Math.max(1e-9, maxX - minX)) * (x1 - x0);
  const Y = (v: number) => y1 - (v / top) * (y1 - y0);
  ctx.font = font(600, 20);
  ctx.textAlign = 'right';
  for (let v = 0; v <= top + 1e-9; v += step) {
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0, Y(v)); ctx.lineTo(x1, Y(v)); ctx.stroke();
    ctx.fillStyle = C.dim;
    ctx.fillText(String(Math.round(v)), x0 - 14, Y(v) + 7);
  }
  ctx.textAlign = 'left';
  const xStep = niceStep(maxX - minX, 5);
  ctx.textAlign = 'center';
  for (let v = Math.ceil(minX / xStep) * xStep; v <= maxX + 1e-9; v += xStep) {
    ctx.fillStyle = C.dim;
    ctx.fillText(xStep < 1 ? v.toFixed(1) : String(Math.round(v)), X(v), y1 + 32);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = C.dim;
  ctx.font = font(700, 20);
  ctx.textAlign = 'right';
  ctx.fillText(spec.yLabel, x1, y + 52);
  ctx.fillText(spec.xLabel, x1, y1 + 62);
  ctx.textAlign = 'left';
  if (pts.length < 2) return;
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0.02)');
  ctx.beginPath();
  ctx.moveTo(X(pts[0].x), y1);
  pts.forEach((p) => ctx.lineTo(X(p.x), Y(Math.max(0, p.y))));
  ctx.lineTo(X(pts[pts.length - 1].x), y1);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(Math.max(0, p.y))) : ctx.moveTo(X(p.x), Y(Math.max(0, p.y)))));
  ctx.strokeStyle = C.silver;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Peak marker
  const peak = pts.reduce((m, p) => (p.y > m.y ? p : m), pts[0]);
  ctx.beginPath(); ctx.arc(X(peak.x), Y(peak.y), 10, 0, Math.PI * 2); ctx.fillStyle = '#ff5a1f'; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.stroke();
  ctx.font = font(800, 22);
  ctx.fillStyle = C.text;
  const lbl = `${Math.round(peak.y)} ${spec.yLabel}`;
  const tx = Math.min(X(peak.x) + 16, x1 - ctx.measureText(lbl).width);
  ctx.fillText(lbl, tx, Math.max(Y(peak.y) - 16, y0 + 4));
}

/** Measure the image height for a spec (sections are stacked). */
function layout(spec: LongImageSpec) {
  const rows = spec.table?.rows.length ?? 0;
  const statRows = Math.ceil(spec.stats.length / 2);
  const parts = {
    header: 300,
    hero: spec.hero ? 250 : 0,
    stats: statRows * 168 + 30,
    route: spec.route && spec.route.points.length > 1 ? 900 : 0,
    chart: spec.chart && spec.chart.points.length > 1 ? 520 : 0,
    table: rows ? 110 + rows * 72 + 30 : 0,
    footer: 190,
  };
  return { parts, height: Object.values(parts).reduce((a, b) => a + b, 0) };
}

export async function renderLongImage(spec: LongImageSpec): Promise<Blob> {
  const { parts, height } = layout(spec);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  const logo = await loadLogo();

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, height);
  // Subtle top glow
  const glow = ctx.createRadialGradient(W / 2, -200, 50, W / 2, -200, 900);
  glow.addColorStop(0, 'rgba(255,255,255,0.10)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 700);

  let y = 0;
  // Header: logo + brand, kind, title, date
  const ls = 96;
  if (logo) {
    ctx.save();
    ctx.beginPath(); ctx.arc(PAD + ls / 2, 64 + ls / 2, ls / 2, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(logo, PAD, 64, ls, ls);
    ctx.restore();
  }
  const bx = PAD + (logo ? ls + 24 : 0);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.text;
  ctx.font = font(900, 40);
  ctx.fillText('CFD', bx, 108);
  const cw = ctx.measureText('CFD ').width;
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 40);
  ctx.fillText('TRACKBERRY', bx + cw, 108);
  ctx.fillStyle = C.dim;
  ctx.font = font(800, 22);
  ctx.fillText(spec.kind.toUpperCase().split('').join(' '), bx, 146);
  ctx.fillStyle = C.text;
  ctx.font = font(800, 54);
  ctx.fillText(fit(ctx, spec.title, INNER), PAD, 236);
  ctx.fillStyle = C.muted;
  ctx.font = font(500, 28);
  ctx.fillText(fit(ctx, spec.subtitle, INNER), PAD, 278);
  y += parts.header;

  if (spec.hero) {
    panel(ctx, y, parts.hero - 30);
    sectionTitle(ctx, spec.hero.label, PAD + 36, y + 56);
    ctx.fillStyle = C.best;
    ctx.font = font(900, 120);
    ctx.fillText(spec.hero.value, PAD + 32, y + 180);
    if (spec.hero.unit) {
      const vw = ctx.measureText(spec.hero.value).width;
      ctx.fillStyle = C.muted;
      ctx.font = font(700, 40);
      ctx.fillText(spec.hero.unit, PAD + 32 + vw + 14, y + 180);
    }
    y += parts.hero;
  }

  // Stat tiles, two per row
  const tw = (INNER - 24) / 2;
  spec.stats.forEach((s, i) => {
    const tx = PAD + (i % 2) * (tw + 24), ty = y + Math.floor(i / 2) * 168;
    roundRect(ctx, tx, ty, tw, 144, 24);
    ctx.fillStyle = C.panel; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.font = font(800, 21);
    ctx.fillText(fit(ctx, s.label.toUpperCase(), tw - 56), tx + 28, ty + 46);
    ctx.fillStyle = C.text;
    ctx.font = font(800, 56);
    const v = fit(ctx, s.value, tw - 56 - (s.unit ? 80 : 0));
    ctx.fillText(v, tx + 28, ty + 112);
    if (s.unit) {
      const vw = ctx.measureText(v).width;
      ctx.fillStyle = C.muted;
      ctx.font = font(700, 26);
      ctx.fillText(s.unit, tx + 28 + vw + 10, ty + 112);
    }
  });
  y += parts.stats;

  if (parts.route && spec.route) {
    panel(ctx, y, parts.route - 30);
    sectionTitle(ctx, 'Route', PAD + 36, y + 52);
    drawRoute(ctx, spec.route, y, parts.route - 30);
    y += parts.route;
  }

  if (parts.chart && spec.chart) {
    panel(ctx, y, parts.chart - 30);
    sectionTitle(ctx, spec.chart.title, PAD + 36, y + 52);
    drawChart(ctx, spec.chart, y, parts.chart - 30);
    y += parts.chart;
  }

  if (parts.table && spec.table) {
    panel(ctx, y, parts.table - 30);
    sectionTitle(ctx, spec.table.title, PAD + 36, y + 56);
    spec.table.rows.forEach((r, i) => {
      const ry = y + 96 + i * 72;
      if (r.highlight) {
        roundRect(ctx, PAD + 16, ry, INNER - 32, 60, 14);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fill();
      } else if (i) {
        ctx.strokeStyle = C.line; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(PAD + 36, ry - 6); ctx.lineTo(PAD + INNER - 36, ry - 6); ctx.stroke();
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = r.highlight ? C.text : C.muted;
      ctx.font = font(r.highlight ? 800 : 600, 30);
      ctx.fillText(r.left, PAD + 40, ry + 31);
      ctx.textAlign = 'right';
      ctx.fillStyle = r.highlight ? C.best : C.text;
      ctx.font = font(r.highlight ? 900 : 700, 32);
      ctx.fillText(r.right, PAD + INNER - 40, ry + 31);
      if (r.note) {
        const rw = ctx.measureText(r.right).width;
        ctx.fillStyle = C.dim;
        ctx.font = font(600, 22);
        ctx.fillText(r.note, PAD + INNER - 40 - rw - 22, ry + 32);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    });
    y += parts.table;
  }

  // Footer
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(PAD, y + 10); ctx.lineTo(W - PAD, y + 10); ctx.stroke();
  ctx.fillStyle = C.silver;
  ctx.font = font(800, 28);
  ctx.fillText('Recorded with CFD TRACKBERRY', PAD, y + 70);
  ctx.fillStyle = C.dim;
  ctx.font = font(500, 22);
  ctx.fillText(fit(ctx, spec.footnote ?? 'Phone GPS data. Times and speeds are approximate.', INNER), PAD, y + 110);
  ctx.fillText('For closed tracks only. Never race on public roads.', PAD, y + 144);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create image'))), 'image/png'));
}
