import { CREW, SHOW_TRACKBERRY_SPLASH } from './services/config';
import { safeSession } from './utils/safeStorage';
import { lazy, Suspense, useEffect, useState, Component, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from './hooks/settings';
import { GpsProvider } from './hooks/gps';
import { TripRecorderProvider } from './hooks/tripRecorder';
import { Layout } from './components/Layout';
import { LoadingScreen } from './components/LoadingScreen';
import { requestPersistentStorage } from './database/db';
import { CrewProvider } from './hooks/crew';
import { CrewGate } from './components/CrewAccess';
import { NovaCopilot } from './components/NovaCopilot';

/** Lazy route that recovers from a stale cached build (old chunk files no longer exist after a deploy). */
function lazyPage<T extends { default: React.ComponentType }>(load: () => Promise<T>) {
  return lazy(() => load().catch((e) => {
    const key = 'dragy.chunkReload';
    // Offline, a reload can't fetch anything new: show the error instead of a blank reload.
    if (navigator.onLine && !safeSession.getItem(key)) { safeSession.setItem(key, '1'); window.location.reload(); }
    throw e;
  }));
}

const loaders = {
  live: () => import('./pages/LivePage'),
  performance: () => import('./pages/PerformancePage'),
  history: () => import('./pages/HistoryPage'),
  tripDetail: () => import('./pages/TripDetailPage'),
  trackSession: () => import('./pages/TrackSessionPage'),
  runDetail: () => import('./pages/RunDetailPage'),
  compare: () => import('./pages/ComparePage'),
  settings: () => import('./pages/SettingsPage'),
  trafficSettings: () => import('./pages/TrafficSettingsPage'),
  track: () => import('./pages/TrackPage'),
  leaderboard: () => import('./pages/LeaderboardPage'),
  account: () => import('./pages/AccountPage'),
  share: () => import('./pages/SharePage'),
  notFound: () => import('./pages/NotFoundPage'),
  exportZip: () => import('./services/exportZip'),
};

/**
 * Load every page's code in the background right after start-up, so all tabs keep working
 * if the signal drops later (not only the page that was open), even before the offline copy is saved.
 */
function preloadAllPages() {
  for (const load of Object.values(loaders)) void load().catch(() => undefined);
}

const LivePage = lazyPage(loaders.live);
const PerformancePage = lazyPage(loaders.performance);
const HistoryPage = lazyPage(loaders.history);
const TripDetailPage = lazyPage(loaders.tripDetail);
const TrackSessionPage = lazyPage(loaders.trackSession);
const RunDetailPage = lazyPage(loaders.runDetail);
const ComparePage = lazyPage(loaders.compare);
const SettingsPage = lazyPage(loaders.settings);
const TrafficSettingsPage = lazyPage(loaders.trafficSettings);
const TrackPage = lazyPage(loaders.track);
const LeaderboardPage = lazyPage(loaders.leaderboard);
const AccountPage = lazyPage(loaders.account);
const SharePage = lazyPage(loaders.share);
const NotFoundPage = lazyPage(loaders.notFound);

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('TRACKBERRY error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ paddingTop: 40 }}>
        <div className="card empty">
          {!navigator.onLine && /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(this.state.error.message) ? <>
            <h3>This page isn't saved yet</h3>
            <p>There's no internet and this page hasn't been saved on this phone yet. Open the app once with data on, wait a few seconds, and every page will work offline. Your saved data is safe.</p>
          </> : <>
            <h3>Something went wrong</h3>
            <p>CFD TRACKBERRY hit an unexpected error. Your saved data is safe on this device.</p>
          </>}
          <pre className="tiny dim" style={{ whiteSpace: 'pre-wrap', maxWidth: '100%' }}>{this.state.error.message}</pre>
          <button className="btn btn-primary" onClick={() => { this.setState({ error: null }); window.location.hash = '#/live'; }}>Back to Live</button>
        </div>
      </div>
    );
  }
}

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Give the brand splash a moment on screen (it animates in); the plain one stays short.
    const id = window.setTimeout(() => setReady(true), SHOW_TRACKBERRY_SPLASH ? 1400 : 650);
    void requestPersistentStorage();
    const pre = window.setTimeout(preloadAllPages, 1500);
    return () => { window.clearTimeout(id); window.clearTimeout(pre); };
  }, []);
  return (
    <SettingsProvider>
      <GpsProvider>
        <TripRecorderProvider>
          <CrewProvider>
          <NovaCopilot />
          <HashRouter>
            <ErrorBoundary>
              <CrewGate>
              <Suspense fallback={<div className="page muted">Loading…</div>}>
                <Routes>
                  <Route element={<Layout />}>
                    <Route index element={<Navigate to="/live" replace />} />
                    <Route path="live" element={<LivePage />} />
                    <Route path="performance" element={<PerformancePage />} />
                    <Route path="track" element={<TrackPage />} />
                    <Route path="garage/*" element={<Navigate to="/live" replace />} />
                    <Route path="history" element={<HistoryPage />} />
                    <Route path="history/trip/:id" element={<TripDetailPage />} />
                    <Route path="history/track/:id" element={<TrackSessionPage />} />
                    <Route path="history/run/:id" element={<RunDetailPage />} />
                    <Route path="history/compare" element={<ComparePage />} />
                    {CREW && <Route path="leaderboard" element={<LeaderboardPage />} />}
                    {CREW && <Route path="account" element={<AccountPage />} />}
                    {CREW && <Route path="account/share" element={<SharePage />} />}
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="settings/traffic" element={<TrafficSettingsPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Routes>
              </Suspense>
              </CrewGate>
            </ErrorBoundary>
          </HashRouter>
          </CrewProvider>
          <LoadingScreen hidden={ready} />
        </TripRecorderProvider>
      </GpsProvider>
    </SettingsProvider>
  );
}
