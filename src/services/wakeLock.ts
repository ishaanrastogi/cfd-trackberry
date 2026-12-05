// Screen Wake Lock (where supported) to keep the display on during live driving.
let sentinel: WakeLockSentinel | null = null;

export async function requestWakeLock(): Promise<boolean> {
  try {
    if (!('wakeLock' in navigator)) return false;
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => { sentinel = null; });
    return true;
  } catch {
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  try { await sentinel?.release(); } catch { /* ignore */ }
  sentinel = null;
}

export const wakeLockActive = () => sentinel != null;
