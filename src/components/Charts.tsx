import { useMemo } from 'react';
import {
  Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler, BarElement, TimeScale,
  type ChartOptions, type ChartData,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import { useSettings } from '../hooks/settings';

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
