import { useMemo } from 'react';
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler, BarElement, TimeScale,
  type ChartOptions, type ChartData,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import { useSettings } from '../hooks/settings';
import { niceRange, type TracePoint } from '../utils/driveReport';
import { speedFromMs, speedLabel } from '../utils/units';

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler, BarElement);
void TimeScale;

ChartJS.defaults.font.family = "Inter, 'SF Pro Display', -apple-system, Roboto, Arial, sans-serif";

/** Theme-aware chart palette: silver/white on dark, near-black on light, then distinct accents for comparisons. */
const PALETTES = {
  dark: { text: '#a9acb3', grid: '#1f1f23', border: '#2a2a2f', bar: '#3a3a40', highlight: '#e8e9ec', series: ['#e8e9ec', '#60a5fa', '#fbbf24', '#34d399', '#f472b6', '#9ca3af'] },
  light: { text: '#4a4c52', grid: '#ececef', border: '#dcdce0', bar: '#c9c9ce', highlight: '#111113', series: ['#111113', '#2563eb', '#d97706', '#059669', '#db2777', '#6b7280'] },
};
export function useChartPalette() {
  const { resolvedTheme } = useSettings();
  return PALETTES[resolvedTheme];
}

export interface XYSeries { label: string; points: { x: number; y: number }[]; color?: string; dashed?: boolean }

export function XYChart({ series, xLabel, yLabel, height = 240, yMin, fill = false }: { series: XYSeries[]; xLabel: string; yLabel: string; height?: number; yMin?: number; fill?: boolean }) {
  const pal = useChartPalette();
  const data: ChartData<'line', { x: number; y: number }[]> = useMemo(() => ({
    datasets: series.map((s, i) => {
      const c = s.color ?? pal.series[i % pal.series.length];
      return {
        label: s.label, data: s.points, borderColor: c, backgroundColor: c + '22', borderWidth: 2, pointRadius: 0, pointHitRadius: 8,
        tension: 0, fill: fill && i === 0, borderDash: s.dashed ? [5, 4] : undefined, parsing: false as const,
      };
    }),
  }), [series, fill, pal]);
  const options: ChartOptions<'line'> = useMemo(() => ({
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'nearest', intersect: false, axis: 'x' },
    plugins: {
      legend: { display: series.length > 1, labels: { boxWidth: 12, boxHeight: 2, color: pal.text } },
      tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${(ctx.parsed.y ?? 0).toFixed(2)} ${yLabel}` , title: (items) => `${(items[0]?.parsed.x ?? 0).toFixed(2)} ${xLabel}` } },
    },
    scales: {
      x: { type: 'linear', title: { display: true, text: xLabel, color: pal.text }, ticks: { color: pal.text }, grid: { color: pal.grid }, border: { color: pal.border } },
      y: { title: { display: true, text: yLabel, color: pal.text }, ticks: { color: pal.text }, grid: { color: pal.grid }, border: { color: pal.border }, min: yMin },
    },
  }), [series.length, xLabel, yLabel, yMin, pal]);
  if (!series.some((s) => s.points.length)) return <div className="muted small center" style={{ padding: 20 }}>No data to chart.</div>;
  return <div className="chart-box" style={{ height }}><Line data={data} options={options} /></div>;
}

/** Speed, height, acceleration: colour-blind-checked against each theme's card. */
const DRIVE_COLORS = {
  dark: { speed: '#4a94ee', height: '#12a594', accel: '#e07b2e' },
  light: { speed: '#2a78d6', height: '#0d9488', accel: '#d9730d' },
};

/**
 * Speed, height and acceleration over time in one chart. Each has its own scale in its own colour;
 * all scales have four equal steps, so they share the same grid lines.
 */
export function DriveChart({ trace, hasHeight, speedRange, height = 270 }: { trace: TracePoint[]; hasHeight: boolean; /** Fixed speed axis in m/s, e.g. the test's own range. */ speedRange?: [number, number]; height?: number }) {
  const { settings, resolvedTheme } = useSettings();
  const u = settings.speedUnit;
  const pal = PALETTES[resolvedTheme], col = DRIVE_COLORS[resolvedTheme];
  const [lo, hi] = speedRange ?? [undefined, undefined];
  const data: ChartData<'line', { x: number; y: number }[]> = useMemo(() => {
    const line = (label: string, yAxisID: string, color: string, borderWidth: number, get: (p: TracePoint) => number | null) => ({
      label, yAxisID, borderColor: color, backgroundColor: color, borderWidth, pointRadius: 0, pointHitRadius: 8, tension: 0, parsing: false as const,
      data: trace.flatMap((p) => { const y = get(p); return y == null ? [] : [{ x: p.x, y }]; }),
    });
    return {
      datasets: [
        line(`Speed (${speedLabel(u)})`, 'speed', col.speed, 2.5, (p) => speedFromMs(p.speed, u)),
        ...(hasHeight ? [line('Height (m)', 'height', col.height, 2, (p) => p.height)] : []),
        line('Acceleration (g)', 'accel', col.accel, 1.75, (p) => p.accel),
      ],
    };
  }, [trace, hasHeight, u, col]);
  const options: ChartOptions<'line'> = useMemo(() => {
    const v = trace.map((p) => speedFromMs(p.speed, u));
    // A test ends at its target speed; ignore the hair over it that interpolation leaves.
    const target = hi ? speedFromMs(hi, u) : 0, vMax = Math.max(...v);
    const speed = niceRange(lo != null ? speedFromMs(lo, u) : Math.min(...v), target && vMax < target * 1.01 ? target : vMax);
    const a = trace.map((p) => p.accel ?? 0);
    const accel = niceRange(Math.min(-0.5, ...a), Math.max(1.5, ...a));
    // Height is centred on the start; at least ±8 m, so GPS height noise doesn't look like hills.
    const top = Math.max(8, ...trace.map((p) => Math.abs(p.height ?? 0)));
    const hr = niceRange(0, top * 2), half = hr.step * 2;
    const axis = (r: { min: number; max: number; step: number }, color: string, position: 'left' | 'right', grid: boolean) => ({
      type: 'linear' as const, position, min: r.min, max: r.max,
      ticks: { color, stepSize: r.step, padding: 4, font: { size: 11, weight: 600 as const } },
      grid: { color: pal.grid, drawOnChartArea: grid, drawTicks: false }, border: { color: pal.border },
    });
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false, axis: 'x' },
      plugins: {
        legend: { labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, pointStyle: 'circle', color: pal.text, padding: 12 } },
        tooltip: { callbacks: { title: (items) => `${(items[0]?.parsed.x ?? 0).toFixed(2)} s`, label: (c) => `${c.dataset.label}: ${(c.parsed.y ?? 0).toFixed(c.dataset.yAxisID === 'accel' ? 2 : 1)}` } },
      },
      scales: {
        x: { type: 'linear', min: 0, max: trace[trace.length - 1]?.x, ticks: { color: pal.text, maxTicksLimit: 6, callback: (t) => `${Math.round(Number(t) * 10) / 10}s` }, grid: { color: pal.grid }, border: { color: pal.border } },
        speed: axis(speed, col.speed, 'right', true),
        accel: axis(accel, col.accel, 'left', false),
        ...(hasHeight ? { height: axis({ min: -half, max: half, step: hr.step }, col.height, 'left', false) } : {}),
      },
    };
  }, [trace, hasHeight, u, lo, hi, pal, col]);
  return <div className="chart-box" style={{ height }}><Line data={data} options={options} /></div>;
}

export function BarChart({ labels, values, yLabel, highlight, height = 220 }: { labels: string[]; values: number[]; yLabel: string; highlight?: number; height?: number }) {
  const pal = useChartPalette();
  const data = useMemo(() => ({
    labels,
    datasets: [{ label: yLabel, data: values, backgroundColor: values.map((_, i) => (i === highlight ? pal.highlight : pal.bar)), borderRadius: 6 }],
  }), [labels, values, highlight, yLabel, pal]);
  const options: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: yLabel, color: pal.text }, ticks: { color: pal.text }, grid: { color: pal.grid }, border: { color: pal.border } }, x: { ticks: { color: pal.text }, grid: { display: false }, border: { color: pal.border } } } };
  if (!values.length) return <div className="muted small center" style={{ padding: 20 }}>No data to chart.</div>;
  return <div className="chart-box" style={{ height }}><Bar data={data} options={options} /></div>;
}
