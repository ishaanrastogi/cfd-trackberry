import { useGps, useSignalQuality } from '../hooks/gps';
import { useSettings } from '../hooks/settings';

const LABEL: Record<string, string> = {
  idle: 'GPS off', requesting: 'Requesting GPS…', denied: 'GPS denied', unavailable: 'No GPS fix', unsupported: 'GPS unsupported',
  acquiring: 'Acquiring fix…', active: 'GPS', lost: 'Signal lost',
};

export function GpsStatusPill() {
  const { status, sample, lastFix } = useGps();
  const { settings } = useSettings();
  const q = useSignalQuality();
  const rough = status !== 'active' && status !== 'denied' && !!lastFix && lastFix.accuracy > settings.accuracyThresholdM;
  const dot = status === 'active' ? (q === 'excellent' || q === 'good' ? 'green' : q === 'fair' ? 'amber' : 'red') : status === 'lost' || status === 'denied' ? 'red' : 'amber';
  const pulse = status === 'acquiring' || status === 'requesting' || status === 'lost';
  return (
    <span className="status-pill" title="GPS status">
      <span className={`dot ${dot} ${pulse ? 'pulse' : ''}`} />
      {rough ? 'Approximate' : LABEL[status]}
      {status === 'active' && sample && <span className="num muted">±{Math.round(sample.accuracy)} m</span>}
    </span>
  );
}

export function SignalBars({ accuracy }: { accuracy: number | null }) {
  const level = accuracy == null ? 0 : accuracy <= 5 ? 4 : accuracy <= 10 ? 3 : accuracy <= 25 ? 2 : 1;
  return (
    <svg width="22" height="16" viewBox="0 0 22 16" aria-label={`Signal level ${level} of 4`}>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 6} y={12 - i * 4} width="4" height={4 + i * 4} rx="1" style={{ fill: i < level ? (level >= 3 ? 'var(--good)' : level === 2 ? 'var(--warn)' : 'var(--bad)') : 'var(--line-strong)' }} />
      ))}
    </svg>
  );
}
