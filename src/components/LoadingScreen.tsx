import { APP_TAGLINE, LogoMark } from './Logo';
import { SHOW_TRACKBERRY_SPLASH } from '../services/config';

export function LoadingScreen({ hidden }: { hidden: boolean }) {
  if (SHOW_TRACKBERRY_SPLASH) {
    // Brand splash: TRACKBERRY wordmark, "from CFD CREW" with the badge. Always dark so the glow reads.
    return (
      <div className={`loading-screen splash-brand ${hidden ? 'hide' : ''}`} aria-hidden={hidden} role="status" aria-label="TRACKBERRY from CFD CREW, loading">
        <img className="splash-wordmark" src={`${import.meta.env.BASE_URL}trackberry-logo.webp`} alt="TRACKBERRY" width={960} height={287} decoding="async" />
        <div className="splash-from">from</div>
        <div className="splash-crew">
          <LogoMark size={76} />
          <div className="splash-crew-name">CFD CREW</div>
        </div>
        <div className="loading-bar" />
        <div className="splash-tagline">{APP_TAGLINE}</div>
      </div>
    );
  }
  return (
    <div className={`loading-screen ${hidden ? 'hide' : ''}`} aria-hidden={hidden} role="status">
      <LogoMark size={132} />
      <div className="center">
        <div style={{ fontWeight: 800, fontSize: 22, letterSpacing: '0.04em' }}>CFD <span className="muted" style={{ fontWeight: 600 }}>TRACKBERRY</span></div>
        <div className="small dim" style={{ marginTop: 6 }}>{APP_TAGLINE}</div>
      </div>
      <div className="loading-bar" />
    </div>
  );
}
