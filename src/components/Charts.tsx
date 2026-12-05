import { useMemo } from 'react';
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler, BarElement, TimeScale,
  type ChartOptions, type ChartData,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler, BarElement);
void TimeScale;

ChartJS.defaults.color = '#a9adb5';
ChartJS.defaults.borderColor = '#26262b';
ChartJS.defaults.font.family = "Inter, 'SF Pro Display', -apple-system, Roboto, Arial, sans-serif";

export const SERIES_COLORS = ['#ff2a1f', '#f5f6f7', '#38bdf8', '#f59e0b', '#22c55e', '#a78bfa'];

export interface XYSeries { label: string; points: { x: number; y: number }[]; color?: string; dashed?: boolean }

export function XYChart({ series, xLabel, yLabel, height = 240, yMin, fill = false }: { series: XYSeries[]; xLabel: string; yLabel: string; height?: number; yMin?: number; fill?: boolean }) {
  const data: ChartData<'line', { x: number; y: number }[]> = useMemo(() => ({
    datasets: series.map((s, i) => {
      const c = s.color ?? SERIES_COLORS[i % SERIES_COLORS.length];
      return {
        label: s.label, data: s.points, borderColor: c, backgroundColor: c + '22', borderWidth: 2, pointRadius: 0, pointHitRadius: 8,
        tension: 0, fill: fill && i === 0, borderDash: s.dashed ? [5, 4] : undefined, parsing: false as const,
      };
    }),
  }), [series, fill]);
  const options: ChartOptions<'line'> = useMemo(() => ({
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'nearest', intersect: false, axis: 'x' },
    plugins: {
      legend: { display: series.length > 1, labels: { boxWidth: 12, boxHeight: 2 } },
      tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${(ctx.parsed.y ?? 0).toFixed(2)} ${yLabel}` , title: (items) => `${(items[0]?.parsed.x ?? 0).toFixed(2)} ${xLabel}` } },
    },
    scales: {
      x: { type: 'linear', title: { display: true, text: xLabel }, grid: { color: '#1c1c20' } },
      y: { title: { display: true, text: yLabel }, grid: { color: '#1c1c20' }, min: yMin },
    },
  }), [series.length, xLabel, yLabel, yMin]);
  if (!series.some((s) => s.points.length)) return <div className="muted small center" style={{ padding: 20 }}>No data to chart.</div>;
  return <div className="chart-box" style={{ height }}><Line data={data} options={options} /></div>;
}

export function BarChart({ labels, values, yLabel, highlight, height = 220 }: { labels: string[]; values: number[]; yLabel: string; highlight?: number; height?: number }) {
  const data = useMemo(() => ({
    labels,
    datasets: [{ label: yLabel, data: values, backgroundColor: values.map((_, i) => (i === highlight ? '#ff2a1f' : '#4b4b52')), borderRadius: 6 }],
  }), [labels, values, highlight, yLabel]);
  const options: ChartOptions<'bar'> = { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { y: { title: { display: true, text: yLabel }, grid: { color: '#1c1c20' } }, x: { grid: { display: false } } } };
  if (!values.length) return <div className="muted small center" style={{ padding: 20 }}>No data to chart.</div>;
  return <div className="chart-box" style={{ height }}><Bar data={data} options={options} /></div>;
}
