import { useEffect, useRef, useState } from 'react';
import { useGForce } from '../hooks/gforce';
import { useSettings } from '../hooks/settings';
import { Segmented } from './ui';

/** Friction-circle G-force meter with peak values. */
export function GMeter({ size = 200, compact = false }: { size?: number; compact?: boolean }) {
  const { settings, update } = useSettings();
  const { g, resetPeaks, sensorState, calibrateSensor } = useGForce(settings.gMeterSource);
  const [busy, setBusy] = useState(false);
  const trail = useRef<{ x: number; y: number }[]>([]);
  const maxG = 1.5;
  const r = 88;
  const px = (v: number) => Math.max(-1, Math.min(1, v / maxG)) * r;
  const x = 100 + px(g.lat);
  const y = 100 - px(g.lon);
  useEffect(() => {
    trail.current.push({ x, y });
    if (trail.current.length > 40) trail.current.shift();
  }, [x, y]);
  const color = g.total > 1 ? 'var(--bad)' : g.total > 0.5 ? 'var(--warn)' : 'var(--good)';

  return (
    <div className="gmeter" style={{ width: '100%', maxWidth: size }}>
      <div style={{ position: 'relative' }}>
        <svg viewBox="0 0 200 200" width="100%" role="img" aria-label={`G-force ${g.total.toFixed(2)} g`}>
          <circle cx="100" cy="100" r={r} style={{ fill: 'var(--surface-2)', stroke: 'var(--line-strong)' }} strokeWidth="2" />
          {[0.5, 1].map((v) => <circle key={v} cx="100" cy="100" r={(v / maxG) * r} fill="none" style={{ stroke: 'var(--line-strong)' }} strokeDasharray="3 4" />)}
          <line x1="12" y1="100" x2="188" y2="100" style={{ stroke: 'var(--line-strong)' }} />
          <line x1="100" y1="12" x2="100" y2="188" style={{ stroke: 'var(--line-strong)' }} />
          <text x="100" y="24" textAnchor="middle" fontSize="8" style={{ fill: 'var(--dim)' }} fontWeight="700">ACCEL</text>
          <text x="100" y="182" textAnchor="middle" fontSize="8" style={{ fill: 'var(--dim)' }} fontWeight="700">BRAKE</text>
          <text x="18" y="97" fontSize="8" style={{ fill: 'var(--dim)' }} fontWeight="700">L</text>
          <text x="178" y="97" fontSize="8" style={{ fill: 'var(--dim)' }} fontWeight="700">R</text>
          <text x={100 + (0.5 / maxG) * r + 2} y="96" fontSize="7" style={{ fill: 'var(--dim)' }}>0.5</text>
          <text x={100 + (1 / maxG) * r + 2} y="96" fontSize="7" style={{ fill: 'var(--dim)' }}>1.0</text>
          <polyline points={trail.current.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" style={{ stroke: color }} strokeOpacity="0.35" strokeWidth="2" />
          <circle cx={x} cy={y} r="9" strokeWidth="2" style={{ fill: color, stroke: 'var(--surface)', filter: `drop-shadow(0 0 6px ${color})`, transition: 'cx .08s linear, cy .08s linear' }} />
        </svg>
        <div className="num" style={{ position: 'absolute', right: 4, bottom: 0, fontWeight: 800, fontSize: compact ? 18 : 22 }}>{g.total.toFixed(2)}<span className="muted" style={{ fontSize: 11 }}> g</span></div>
      </div>
      {!compact && (
        <>
          <div className="tiles" style={{ gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginTop: 6 }}>
            {[['ACC', g.peakAccel], ['BRK', g.peakBrake], ['L', g.peakLeft], ['R', g.peakRight]].map(([l, v]) => (
              <div key={l as string} className="tile" style={{ padding: '6px 4px', textAlign: 'center' }}><div className="tile-label">{l}</div><div className="num" style={{ fontWeight: 800 }}>{(v as number).toFixed(2)}</div></div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <div className="grow"><Segmented ariaLabel="G source" value={settings.gMeterSource} onChange={(v) => update({ gMeterSource: v })} options={[{ value: 'gps', label: 'GPS' }, { value: 'sensor', label: 'Sensor' }]} /></div>
            <button className="btn btn-sm btn-ghost" onClick={resetPeaks}>Reset</button>
          </div>
          {settings.gMeterSource === 'sensor' && (
            <div className="tiny dim" style={{ marginTop: 6 }}>
              {sensorState === 'unsupported' ? 'Motion sensor not available in this browser.'
                : sensorState === 'denied' ? 'Motion permission denied.'
                : sensorState === 'active' ? 'Sensor calibrated. Recalibrate if you move the mount.'
                : 'Mount the phone facing you, keep the car still, then calibrate.'}
              {sensorState !== 'unsupported' && <button className="btn btn-sm" style={{ marginLeft: 6 }} disabled={busy} onClick={async () => { setBusy(true); await calibrateSensor(); setBusy(false); }}>{busy ? 'Calibrating…' : 'Calibrate'}</button>}
            </div>
          )}
          {settings.gMeterSource === 'gps' && <div className="tiny dim" style={{ marginTop: 6 }}>From GPS speed & heading changes. No mounting needed; approximate at ~1 Hz.</div>}
        </>
      )}
    </div>
  );
}
