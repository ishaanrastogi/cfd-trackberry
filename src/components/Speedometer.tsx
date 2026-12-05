import { useEffect, useRef, useState } from 'react';
import type { SpeedUnit } from '../types';
import { speedFromMs, speedLabel } from '../utils/units';

/**
 * Display-only animation: eases the shown value toward the (already filtered) target each frame.
 * The time constant is short (~120 ms) so it adds negligible latency; it only removes visual steps
 * between GPS samples. It never feeds back into recorded data.
 */
export function useAnimatedValue(target: number, tauMs = 120): number {
  const [shown, setShown] = useState(target);
  const ref = useRef({ value: target, target, last: 0 });
  ref.current.target = target;
  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      const s = ref.current;
      const dt = s.last ? Math.min(100, now - s.last) : 16;
      s.last = now;
      const diff = s.target - s.value;
      if (Math.abs(diff) < 0.02) s.value = s.target;
      else s.value += diff * (1 - Math.exp(-dt / tauMs));
      setShown((prev) => (Math.abs(prev - s.value) > 0.005 ? s.value : prev));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tauMs]);
  return shown;
}

const START = 135; // degrees (SVG, clockwise from +x)
const SWEEP = 270;

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
function arc(cx: number, cy: number, r: number, from: number, to: number): string {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
}

export function scaleMaxFor(unit: SpeedUnit, peak: number): number {
  const steps = unit === 'mph' ? [80, 120, 160, 200, 250] : [140, 200, 260, 320, 400];
  return steps.find((s) => s >= peak * 1.05) ?? steps[steps.length - 1];
}

interface Props {
  speedMs: number | null;
  peakMs: number;
  unit: SpeedUnit;
  stale?: boolean;
  compact?: boolean;
  showPeak?: boolean;
  label?: string;
}

export function Speedometer({ speedMs, peakMs, unit, stale, compact, showPeak = true, label }: Props) {
  const target = speedMs == null ? 0 : speedFromMs(speedMs, unit);
  const shown = useAnimatedValue(target);
  const peak = speedFromMs(peakMs, unit);
  const max = scaleMaxFor(unit, Math.max(peak, shown));
  const frac = Math.min(1, Math.max(0, shown / max));
  const peakFrac = Math.min(1, peak / max);
  const cx = 100, cy = 100, r = 84;
  const ticks = [];
  const major = max <= 160 ? 20 : max <= 260 ? 20 : 40;
  for (let v = 0; v <= max; v += major / 2) {
    const deg = START + (v / max) * SWEEP;
    const isMajor = v % major === 0;
    const [x1, y1] = polar(cx, cy, r - 12, deg);
    const [x2, y2] = polar(cx, cy, r - (isMajor ? 22 : 17), deg);
    ticks.push(<line key={`t${v}`} x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: v >= max * 0.75 ? 'var(--gauge-hot)' : 'var(--gauge-tick)' }} strokeWidth={isMajor ? 2 : 1} />);
    if (isMajor && !compact) {
      const [tx, ty] = polar(cx, cy, r - 33, deg);
      ticks.push(<text key={`l${v}`} x={tx} y={ty} style={{ fill: 'var(--gauge-tick)' }} fontSize="8" fontWeight="700" textAnchor="middle" dominantBaseline="middle">{v}</text>);
    }
  }
  const [px, py] = polar(cx, cy, r, START + peakFrac * SWEEP);
  const display = speedMs == null ? '--' : Math.round(shown).toString();
  return (
    <div className={`speedo ${compact ? 'compact' : ''} ${stale ? 'speedo-stale' : ''}`} aria-live="off">
      <svg viewBox="0 0 200 200" role="img" aria-label={`Speed ${display} ${speedLabel(unit)}`}>
        <defs>
          <linearGradient id="spdg" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--gauge-a)' }} />
            <stop offset="1" style={{ stopColor: 'var(--gauge-b)' }} />
          </linearGradient>
        </defs>
        <path d={arc(cx, cy, r, START, START + SWEEP)} style={{ stroke: 'var(--gauge-track)' }} strokeWidth="10" fill="none" strokeLinecap="round" />
        {frac > 0.001 && (
          <path d={arc(cx, cy, r, START, START + frac * SWEEP)} stroke="url(#spdg)" strokeWidth="10" fill="none" strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 5px var(--accent-glow))' }} />
        )}
        {ticks}
        {showPeak && peak > 0 && <circle cx={px} cy={py} r="4" style={{ fill: 'var(--bg)', stroke: 'var(--text)' }} strokeWidth="2"><title>Peak</title></circle>}
      </svg>
      <div className="speedo-readout">
        <div className="speedo-value num">{display}</div>
        <div className="speedo-unit">{label ?? speedLabel(unit)}</div>
        {showPeak && !compact && <div className="speedo-peak">PEAK <b className="num">{Math.round(peak)}</b></div>}
      </div>
    </div>
  );
}
