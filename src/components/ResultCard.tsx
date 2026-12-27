import { forwardRef, useId, useMemo } from 'react';
import type { PerformanceRun, RunSample, SpeedUnit } from '../types';
import { TrackBerryLogo } from './Logo';
import { carName } from '../utils/crew';
import { runReport } from '../utils/driveReport';
import { timingSource } from '../utils/fusedRun';
import { fmtDate } from '../utils/format';
import { speedFromKmh, speedFromMs, speedLabel } from '../utils/units';

interface Props { run: PerformanceRun; samples: RunSample[]; isPb: boolean; unit: SpeedUnit }

const CURVE_W = 306, CURVE_H = 72;

/** Speed from start to finish, on the same curve as the run report. */
function SpeedCurve({ run, samples, unit }: Omit<Props, 'isPb'>) {
  const id = useId().replace(/[^\w-]/g, '');
  const trace = useMemo(() => runReport(run, samples)?.trace ?? [], [run, samples]);
  if (trace.length < 2) return null;
  const speeds = trace.map((p) => p.speed);
  const lo = Math.min(...speeds), hi = Math.max(...speeds), end = trace[trace.length - 1].x;
  if (hi - lo < 0.1 || end <= 0) return null;
  const pts = trace.map((p) => [(p.x / end) * CURVE_W, CURVE_H - 6 - ((p.speed - lo) / (hi - lo)) * (CURVE_H - 12)]);
  const line = `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`;
  const label = (v: number) => Math.round(speedFromMs(v, unit));
  return (
    <div className="rc-curve">
      <svg viewBox={`0 0 ${CURVE_W} ${CURVE_H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}l`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={CURVE_W} y2="0"><stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor="#ff4d7d" /><stop offset="1" stopColor="#ff0050" /></linearGradient>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff0050" stopOpacity=".38" /><stop offset="1" stopColor="#ff0050" stopOpacity="0" /></linearGradient>
        </defs>
        <path d={`${line}L${CURVE_W} ${CURVE_H}L0 ${CURVE_H}Z`} fill={`url(#${id}f)`} />
        <path d={line} fill="none" stroke={`url(#${id}l)`} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="rc-axis num"><span>{label(speeds[0])}</span><span>{label(speeds[speeds.length - 1])} {speedLabel(unit)}</span></div>
    </div>
  );
}

/** Shareable result card. Contains only the recorded result — nothing invented. */
export const ResultCard = forwardRef<HTMLDivElement, Props>(function ResultCard({ run, samples, isPb, unit }, ref) {
  const r = run.result;
  const speed = (kmh: number | null, digits: number) => (kmh != null ? speedFromKmh(kmh, unit).toFixed(digits) : null);
  const g = (a: number | null) => (a != null ? (a / 9.80665).toFixed(2) : null);
  const stats: [label: string, value: string | null, unit: string][] = [
    ['Peak speed', speed(r.peakSpeedKmh, 0), speedLabel(unit)],
    ['Trap speed', speed(r.trapSpeedKmh, 1), speedLabel(unit)],
    ['Distance', r.distanceM != null ? r.distanceM.toFixed(0) : null, 'm'],
    ['Avg accel', g(r.avgAccelMs2), 'g'],
    ['Peak accel', g(r.peakAccelMs2), 'g'],
    ['GPS data', r.quality.grade.toUpperCase(), r.startEstimated || r.endEstimated ? 'est.' : ''],
  ];
  return (
    <div ref={ref} className="result-card">
      <div className="rc-top">
        <div className="rc-logo"><TrackBerryLogo /></div>
        {isPb && <span className="rc-pb">PERSONAL BEST</span>}
      </div>
      <div className="rc-test">{run.testName}</div>
      <div className="rc-time num">{r.elapsedS != null ? r.elapsedS.toFixed(2) : '--'}<small>s</small></div>
      <div className="rc-sub">{run.car && <><b>{carName(run.car)}</b> · </>}{fmtDate(run.startedAt)}</div>
      <SpeedCurve run={run} samples={samples} unit={unit} />
      <div className="rc-meta">
        {stats.map(([label, value, suffix]) => (
          <div key={label}><div className="l">{label}</div><div className="v num">{value ?? '--'}{value != null && suffix && <small>{suffix}</small>}</div></div>
        ))}
      </div>
      <div className="rc-foot"><span>{timingSource(r)}</span><span>CFD&apos;s TrackBerry</span></div>
    </div>
  );
});
