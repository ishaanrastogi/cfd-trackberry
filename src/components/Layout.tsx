import { NavLink, Link, Outlet } from 'react-router-dom';
import { LogoMark, Wordmark } from './Logo';
import { IconFlag, IconGarage, IconHistory, IconLive, IconSettings, IconWifiOff } from './Icons';
import { GpsStatusPill } from './GpsStatus';
import { useActiveVehicle, useOnline } from '../hooks/misc';
import { ToastHost } from './ui';
import { UpdatePrompt } from './UpdatePrompt';

const NAV = [
  { to: '/live', label: 'LIVE', Icon: IconLive },
  { to: '/performance', label: 'TESTS', Icon: IconFlag },
  { to: '/garage', label: 'GARAGE', Icon: IconGarage },
  { to: '/history', label: 'HISTORY', Icon: IconHistory },
  { to: '/settings', label: 'SETTINGS', Icon: IconSettings },
];

export function Layout() {
  const online = useOnline();
  const { vehicle } = useActiveVehicle();
  return (
    <div className="app">
      <header className="app-header">
        <Link to="/live" className="brand" aria-label="Henry's Car Telemetry home">
          <LogoMark size={34} />
          <Wordmark compact={false} />
        </Link>
        <div className="col" style={{ alignItems: 'flex-end', gap: 4 }}>
          <GpsStatusPill />
          <Link to="/garage" className="tiny muted" style={{ textDecoration: 'none', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {vehicle ? `🚗 ${vehicle.nickname || vehicle.model}` : 'No vehicle selected'}
          </Link>
        </div>
      </header>
      {!online && (
        <div className="offline-pill"><span className="chip amber"><IconWifiOff width={12} height={12} /> OFFLINE — maps & traffic need internet</span></div>
      )}
      <main className="app-main">
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label="Main navigation">
        {NAV.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon />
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
  return <footer className="app-footer">Henry&apos;s Car Telemetry · Know Your Car. Measure Its Performance.</footer>;
}
