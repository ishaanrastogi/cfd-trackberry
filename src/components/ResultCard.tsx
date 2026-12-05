import { forwardRef } from 'react';
import type { PerformanceRun, Vehicle, SpeedUnit } from '../types';
import { LogoMark } from './Logo';
import { fmtDate } from '../utils/format';
import { speedFromKmh, speedLabel } from '../utils/units';

interface Props { run: PerformanceRun; vehicle: Vehicle | null; isPb: boolean; modSummary: string; unit: SpeedUnit }

/** Shareable result card. Contains only the recorded result — nothing invented. */
export const ResultCard = forwardRef<HTMLDivElement, Props>(function ResultCard({ run, vehicle, isPb, modSummary, unit }, ref) {
  const r = run.result;
  const cond = vehicle ? (vehicle.condition === 'oem_plus' ? 'OEM+' : vehicle.condition.toUpperCase()) : '';
  const trap = r.trapSpeedKmh != null ? `${speedFromKmh(r.trapSpeedKmh, unit).toFixed(1)} ${speedLabel(unit)}` : '--';
  return (
    <div ref={ref} className="result-card">
      <div className="rc-top">
        <div className="row"><LogoMark size={28} /><div className="rc-brand">HENRY&apos;S CAR <span>TELEMETRY</span></div></div>
        {isPb && <span className="pb-badge">PERSONAL BEST</span>}
      </div>
      <div className="rc-test">{run.testName}</div>
      <div className="rc-time num">{r.elapsedS != null ? r.elapsedS.toFixed(2) : '--'}<small>s</small></div>
      <div className="rc-meta">
        <div><div className="l">Trap speed</div><div className="v num">{trap}</div></div>
        <div><div className="l">Date</div><div className="v">{fmtDate(run.startedAt)}</div></div>
        <div><div className="l">Peak speed</div><div className="v num">{r.peakSpeedKmh != null ? `${speedFromKmh(r.peakSpeedKmh, unit).toFixed(0)} ${speedLabel(unit)}` : '--'}</div></div>
        <div><div className="l">GPS data</div><div className="v">{r.quality.grade.toUpperCase()}{r.startEstimated || r.endEstimated ? ' · est.' : ''}</div></div>
      </div>
      <div className="rc-veh">
        <div className="row-between">
          <div className="n">{vehicle?.nickname || (vehicle ? `${vehicle.make} ${vehicle.model}` : 'No vehicle selected')}</div>
          {cond && <span className={`chip ${vehicle?.condition}`}>{cond}</span>}
        </div>
        {vehicle && <div className="m">{[vehicle.year, vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(' ')}</div>}
        {modSummary && <div className="rc-mods">{modSummary}</div>}
      </div>
      <div className="rc-foot"><span>Phone GPS · not a certified timing device</span><span>HCT</span></div>
    </div>
  );
});
