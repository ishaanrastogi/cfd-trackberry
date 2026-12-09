import { forwardRef } from 'react';
import type { PerformanceRun, SpeedUnit } from '../types';
import { LogoMark } from './Logo';
import { fmtDate } from '../utils/format';
import { speedFromKmh, speedLabel } from '../utils/units';

interface Props { run: PerformanceRun; isPb: boolean; unit: SpeedUnit }

/** Shareable result card. Contains only the recorded result — nothing invented. */
export const ResultCard = forwardRef<HTMLDivElement, Props>(function ResultCard({ run, isPb, unit }, ref) {
  const r = run.result;
  const trap = r.trapSpeedKmh != null ? `${speedFromKmh(r.trapSpeedKmh, unit).toFixed(1)} ${speedLabel(unit)}` : '--';
  return (
    <div ref={ref} className="result-card">
      <div className="rc-top">
        <div className="row"><LogoMark size={40} /><div className="rc-brand">CFD <span>TRACKBERRY</span></div></div>
        {isPb && <span className="pb-badge">PERSONAL BEST</span>}
      </div>
      <div className="rc-test">{run.testName}</div>
      <div className="rc-time num">{r.elapsedS != null ? r.elapsedS.toFixed(2) : '--'}<small>s</small></div>
      <div className="rc-meta">
        <div><div className="l">Trap speed</div><div className="v num">{trap}</div></div>
        <div><div className="l">Date</div><div className="v">{fmtDate(run.startedAt)}</div></div>
        <div><div className="l">Peak speed</div><div className="v num">{r.peakSpeedKmh != null ? `${speedFromKmh(r.peakSpeedKmh, unit).toFixed(0)} ${speedLabel(unit)}` : '--'}</div></div>
        <div><div className="l">Avg accel</div><div className="v num">{r.avgAccelMs2 != null ? `${(r.avgAccelMs2 / 9.80665).toFixed(2)} g` : '--'}</div></div>
        <div><div className="l">Distance</div><div className="v num">{r.distanceM != null ? `${r.distanceM.toFixed(0)} m` : '--'}</div></div>
        <div><div className="l">GPS data</div><div className="v">{r.quality.grade.toUpperCase()}{r.startEstimated || r.endEstimated ? ' · est.' : ''}</div></div>
      </div>
      <div className="rc-foot"><span>Phone GPS · not a certified timing device</span><span>Crazy Fast Driver&apos;s Crew</span></div>
    </div>
  );
});
