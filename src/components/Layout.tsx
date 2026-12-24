import { NavLink, Link, Outlet, useLocation } from 'react-router-dom';
import { LogoMark, Wordmark, APP_NAME, APP_TAGLINE } from './Logo';
import { IconFlag, IconHistory, IconLive, IconSettings, IconTimer, IconTrophy, IconWifiOff } from './Icons';
import { GpsStatusPill } from './GpsStatus';
import { NovaMicButton, NovaVoice } from './NovaVoice';
import { CREW, NOVA_VOICE } from '../services/config';
import { useOnline } from '../hooks/misc';
import { ToastHost } from './ui';
import { UpdatePrompt } from './UpdatePrompt';
import { MoveNotice } from './MoveNotice';
import { UpdateNotice } from './UpdateNotice';

const NAV = [
  { to: '/live', label: 'Live', Icon: IconLive },
  { to: '/track', label: 'Track', Icon: IconFlag },
  { to: '/performance', label: 'Tests', Icon: IconTimer },
  // With the crew on, History opens from the top of Settings.
  CREW ? { to: '/leaderboard', label: 'Leaderboard', Icon: IconTrophy } : { to: '/history', label: 'History', Icon: IconHistory },
  { to: '/settings', label: 'Settings', Icon: IconSettings },
];

export function Layout() {
  const online = useOnline();
  const { pathname } = useLocation();
  return (
    <div className="app">
      <header className="app-header">
        <Link to="/live" className="brand" aria-label={`${APP_NAME} home`}>
          <LogoMark size={34} />
          <Wordmark />
        </Link>
        <div className="row" style={{ gap: 8 }}>
          {NOVA_VOICE && <NovaMicButton />}
          <GpsStatusPill />
        </div>
      </header>
      {NOVA_VOICE && <><NovaVoice /><div className="nova-mic-landscape"><NovaMicButton /></div></>}
      {!online && (
        <div className="offline-pill"><span className="chip amber"><IconWifiOff width={12} height={12} /> Offline · maps and traffic need internet</span></div>
      )}
      <MoveNotice />
      <UpdateNotice />
      <main className={`app-main ${pathname === '/live' ? 'has-live' : ''}`}>
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Main navigation">
        {NAV.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="nav-ico"><Icon /></span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <ToastHost />
      <UpdatePrompt />
    </div>
  );
}

export function Footer() {
  return <footer className="app-footer">{APP_NAME} · {APP_TAGLINE}</footer>;
}
