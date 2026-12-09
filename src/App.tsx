import { SHOW_TRACKBERRY_SPLASH } from './services/config';
import { safeSession } from './utils/safeStorage';
import { lazy, Suspense, useEffect, useState, Component, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from './hooks/settings';
import { GpsProvider } from './hooks/gps';
import { TripRecorderProvider } from './hooks/tripRecorder';
import { Layout } from './components/Layout';
import { LoadingScreen } from './components/LoadingScreen';
import { requestPersistentStorage } from './database/db';
import { NovaCopilot } from './components/NovaCopilot';

/** Lazy route that recovers from a stale cached build (old chunk files no longer exist after a deploy). */
function lazyPage<T extends { default: React.ComponentType }>(load: () => Promise<T>) {
  return lazy(() => load().catch((e) => {
    const key = 'dragy.chunkReload';
    if (!safeSession.getItem(key)) { safeSession.setItem(key, '1'); window.location.reload(); }
    throw e;
  }));
}

const LivePage = lazyPage(() => import('./pages/LivePage'));
const PerformancePage = lazyPage(() => import('./pages/PerformancePage'));
const HistoryPage = lazyPage(() => import('./pages/HistoryPage'));
const TripDetailPage = lazyPage(() => import('./pages/TripDetailPage'));
const TrackSessionPage = lazyPage(() => import('./pages/TrackSessionPage'));
const RunDetailPage = lazyPage(() => import('./pages/RunDetailPage'));
const ComparePage = lazyPage(() => import('./pages/ComparePage'));
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'));
const TrafficSettingsPage = lazyPage(() => import('./pages/TrafficSettingsPage'));
const TrackPage = lazyPage(() => import('./pages/TrackPage'));
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('TRACKBERRY error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ paddingTop: 40 }}>
        <div className="card empty">
          <h3>Something went wrong</h3>
          <p>CFD TRACKBERRY hit an unexpected error. Your saved data is safe on this device.</p>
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
    return () => window.clearTimeout(id);
  }, []);
  return (
    <SettingsProvider>
      <GpsProvider>
        <TripRecorderProvider>
          <NovaCopilot />
          <HashRouter>
            <ErrorBoundary>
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
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="settings/traffic" element={<TrafficSettingsPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </HashRouter>
          <LoadingScreen hidden={ready} />
        </TripRecorderProvider>
      </GpsProvider>
    </SettingsProvider>
  );
}
