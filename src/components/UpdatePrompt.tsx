import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTripRecorder } from '../hooks/tripRecorder';
import { markOfflineReady } from '../services/offlineReady';
import { toast } from './ui';

/**
 * Service worker registration. New versions install and take control by themselves
 * (skipWaiting + clientsClaim), so phones never get stuck on an old cached build.
 * The page reloads to the new version straight away, except during a trip, when it waits.
 */
export function UpdatePrompt() {
  const rec = useTripRecorder();
  const busy = rec.state === 'recording' || rec.state === 'paused';
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [pending, setPending] = useState(false);

  useRegisterSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // iOS rarely checks for updates on its own: check on open, when the app returns to the foreground, and hourly.
      const check = () => { if (navigator.onLine) void reg.update().catch(() => undefined); };
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.setInterval(check, 60 * 60 * 1000);
    },
    onOfflineReady() {
      // First visit: every app file is now saved on the phone.
      markOfflineReady();
      toast('Saved for offline. TrackBerry now opens with mobile data off.');
    },
    onRegisterError(e) { console.warn('Service worker registration failed', e); },
  });

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let had = !!navigator.serviceWorker.controller;
    const onChange = () => {
      if (!had) { had = true; return; } // first install, nothing to refresh
      if (busyRef.current) setPending(true);
      else window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);

  // Apply a waiting update as soon as the trip ends.
  useEffect(() => { if (pending && !busy) window.location.reload(); }, [pending, busy]);

  if (!pending) return null;
  return <div className="update-toast" role="status">Update downloaded. It will apply when this trip ends.</div>;
}
