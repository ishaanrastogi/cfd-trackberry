import { lazy, Suspense, useEffect, useState, Component, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from './hooks/settings';
import { GpsProvider } from './hooks/gps';
import { TripRecorderProvider } from './hooks/tripRecorder';
import { Layout } from './components/Layout';
import { LoadingScreen } from './components/LoadingScreen';
import { requestPersistentStorage } from './database/db';
import { NovaCopilot } from './components/NovaCopilot';

const LivePage = lazy(() => import('./pages/LivePage'));
const PerformancePage = lazy(() => import('./pages/PerformancePage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const TripDetailPage = lazy(() => import('./pages/TripDetailPage'));
const RunDetailPage = lazy(() => import('./pages/RunDetailPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const TrafficSettingsPage = lazy(() => import('./pages/TrafficSettingsPage'));
const TrackPage = lazy(() => import('./pages/TrackPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Dragy error', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ paddingTop: 40 }}>
        <div className="card empty">
          <h3>Something went wrong</h3>
          <p>CFD CREW Dragy hit an unexpected error. Your saved data is safe on this device.</p>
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
    const id = window.setTimeout(() => setReady(true), 650);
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
