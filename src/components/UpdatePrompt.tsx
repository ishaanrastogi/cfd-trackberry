import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Service worker registration with an "update available" prompt and offline-ready notice. */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({
    onRegisterError(e) { console.warn('Service worker registration failed', e); },
  });
  // The "ready offline" notice is informational: hide it automatically.
  useEffect(() => {
    if (!offlineReady || needRefresh) return;
    const id = window.setTimeout(() => setOfflineReady(false), 4000);
    return () => window.clearTimeout(id);
  }, [offlineReady, needRefresh, setOfflineReady]);
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="update-toast" role="status">
      {needRefresh ? 'A new version of Henry’s Car Telemetry is available.' : 'App ready to work offline.'}
      {needRefresh && <button className="btn btn-sm btn-primary" onClick={() => updateServiceWorker(true)}>Update</button>}
      <button className="btn btn-sm btn-ghost" onClick={() => { setNeedRefresh(false); setOfflineReady(false); }}>Dismiss</button>
    </div>
  );
}
