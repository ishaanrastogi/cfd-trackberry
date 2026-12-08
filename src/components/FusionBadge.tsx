import { useFusion } from '../hooks/fusion';

/** "Fused" / "Learning" / "GPS" pill, with the iPhone motion permission button when needed. */
export function FusionBadge() {
  const f = useFusion();
  if (!f.enabled) return null;
  if (f.access === 'needs-permission') {
    return <button className="status-pill fusion-pill" onClick={() => void f.requestPermission()} title="Allow motion sensors for sensor fusion">Enable sensors</button>;
  }
  const label = f.access === 'denied' ? 'GPS only (sensors blocked)' : f.access === 'unsupported' ? 'GPS only' : f.state === 'fused' ? 'Fused' : f.state === 'learning' ? 'Fusion: learning' : 'GPS';
  const cls = f.state === 'fused' ? 'green' : f.state === 'learning' ? 'amber' : 'grey';
  const tip = f.state === 'learning' ? 'Drive normally: a few speed-ups and slow-downs teach the app which way the phone faces. Keep the mount firm.' : f.state === 'fused' ? 'GPS + motion sensors combined' : 'Using GPS only';
  return <span className="status-pill fusion-pill" title={tip}><span className={`dot ${cls}`} />{label}</span>;
}
