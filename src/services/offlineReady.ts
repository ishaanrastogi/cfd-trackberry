import { useEffect, useState } from 'react';

/**
 * "Works offline" status. The app opens with no internet once the service worker has saved
 * every app file (it only takes control after the whole precache is stored), so a controlling
 * service worker means the app is ready offline.
 */
export type OfflineState = 'ready' | 'saving' | 'unsupported';

const listeners = new Set<(s: OfflineState) => void>();
let forced = false;

function current(): OfflineState {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  return forced || navigator.serviceWorker.controller ? 'ready' : 'saving';
}

/** Called when the service worker reports that every file is saved. */
export function markOfflineReady() {
  forced = true;
  listeners.forEach((l) => l('ready'));
}

export function useOfflineState(): OfflineState {
  const [state, setState] = useState<OfflineState>(current);
  useEffect(() => {
    const update = () => setState(current());
    listeners.add(setState);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', update);
      void navigator.serviceWorker.ready.then(update).catch(() => undefined);
    }
    return () => {
      listeners.delete(setState);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', update);
    };
  }, []);
  return state;
}
