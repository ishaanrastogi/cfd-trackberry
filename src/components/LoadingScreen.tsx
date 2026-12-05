import { LogoMark } from './Logo';

export function LoadingScreen({ hidden }: { hidden: boolean }) {
  return (
    <div className={`loading-screen ${hidden ? 'hide' : ''}`} aria-hidden={hidden} role="status">
      <LogoMark size={84} />
      <div className="center">
        <div style={{ fontWeight: 800, fontSize: 20 }}>Henry&apos;s Car <span className="red">Telemetry</span></div>
        <div className="brand-tag" style={{ marginTop: 4 }}>Know Your Car. Measure Its Performance.</div>
      </div>
      <div className="loading-bar" />
    </div>
  );
}
