/**
 * Keep the screen on while the app is open (all tabs, including Tests after a run finishes).
 *  - Screen Wake Lock API where available; re-acquired whenever the browser drops it
 *    (it is released automatically when the app goes to the background or the screen is locked).
 *  - Fallback for browsers without it, and for iPhone Home Screen apps where the API is unreliable:
 *    a tiny silent, muted, looping video, started on the first tap (browsers only allow playback after a tap).
 */
// Inlined as a data URL (1.5 KB) so it plays with no internet: iPhone Safari can't play a video
// that the service worker serves from its cache (it needs byte-range replies).
import keepAwakeSrc from '../assets/keepawake.mp4?inline';

let sentinel: WakeLockSentinel | null = null;
let started = false;
let video: HTMLVideoElement | null = null;
let wanted = true;

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function requestLock(): Promise<boolean> {
  if (!wanted || sentinel || document.visibilityState !== 'visible') return !!sentinel;
  try {
    if (!('wakeLock' in navigator)) return false;
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => {
      sentinel = null;
      // Dropped while still visible (some browsers do this): take it again.
      if (wanted && document.visibilityState === 'visible') window.setTimeout(() => void requestLock(), 500);
    });
    return true;
  } catch {
    return false;
  }
}

function startVideo() {
  if (!wanted) return;
  if (!video) {
    video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.muted = true;
    video.loop = true;
    video.title = 'Keep screen on';
    video.src = keepAwakeSrc;
    Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none', left: '0', bottom: '0', zIndex: '-1' });
    document.body.appendChild(video);
  }
  if (video.paused) void video.play().catch(() => undefined);
}

async function ensure() {
  if (!wanted || document.visibilityState !== 'visible') return;
  const ok = await requestLock();
  if (!ok || isIOS()) startVideo();
}

/** Call once at app start. */
export function keepScreenOn() {
  if (started || typeof document === 'undefined') return;
  started = true;
  void ensure();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void ensure(); });
  // Taps make video playback (and on some browsers the lock) allowed.
  const onTap = () => void ensure();
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, onTap, { passive: true, capture: true }));
  // Safety net: check every 15 s.
  window.setInterval(() => void ensure(), 15000);
}

export function setKeepScreenOn(on: boolean) {
  wanted = on;
  if (on) void ensure();
  else { void sentinel?.release().catch(() => undefined); sentinel = null; video?.pause(); }
}

/** Kept for pages that asked for the lock themselves: now app-wide, so these just make sure it is on. */
export async function requestWakeLock(): Promise<boolean> { await ensure(); return wakeLockActive(); }
export async function releaseWakeLock(): Promise<void> { /* app-wide: never released by a page */ }

export const wakeLockActive = () => sentinel != null || (video != null && !video.paused);
