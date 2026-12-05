import { APP_TAGLINE, LogoMark } from './Logo';

export function LoadingScreen({ hidden }: { hidden: boolean }) {
  return (
    <div className={`loading-screen ${hidden ? 'hide' : ''}`} aria-hidden={hidden} role="status">
      <LogoMark size={132} />
      <div className="center">
        <div style={{ fontWeight: 800, fontSize: 22, letterSpacing: '0.04em' }}>CFD CREW <span className="muted" style={{ fontWeight: 600 }}>Dragy</span></div>
        <div className="small dim" style={{ marginTop: 6 }}>{APP_TAGLINE}</div>
      </div>
      <div className="loading-bar" />
    </div>
  );
}
