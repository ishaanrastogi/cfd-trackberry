import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * The page itself scrolls (not a box inside it): on iPhone an inner scroll box sometimes stops responding,
 * and the browser's own bars only shrink out of the way when the page scrolls.
 */

let locks = 0;
/** Stops the page behind a dialog or full-screen layer from scrolling while it is open. */
export function useScrollLock() {
  useEffect(() => {
    const root = document.documentElement;
    if (++locks === 1) root.classList.add('scroll-locked');
    return () => { if (--locks === 0) root.classList.remove('scroll-locked'); };
  }, []);
}

/** New pages open at the top; going back returns to where that page was. */
export function useScrollPositions() {
  const { key, pathname } = useLocation();
  const type = useNavigationType();
  const saved = useRef(new Map<string, number>());
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!('scrollRestoration' in window.history)) return;
    window.history.scrollRestoration = 'manual';
    return () => { window.history.scrollRestoration = 'auto'; };
  }, []);

  useLayoutEffect(() => {
    const positions = saved.current;
    const entry = `${key} ${pathname}`; // links opened from outside the app all share one key
    const samePage = lastPath.current === pathname;
    lastPath.current = pathname;
    let frame = 0;
    let restoring = false;
    const remember = () => { if (!restoring) positions.set(entry, window.scrollY); };
    const target = type === 'POP' ? positions.get(entry) ?? 0 : 0;
    const stop = () => { restoring = false; cancelAnimationFrame(frame); };
    if (!(type === 'REPLACE' && samePage)) {
      window.scrollTo(0, target);
      if (target > 0) {
        // Saved trips and runs load a moment later: keep trying until the page is long enough.
        restoring = true;
        const until = Date.now() + 1000;
        const retry = () => {
          if (Math.abs(window.scrollY - target) < 2 || Date.now() > until) { restoring = false; return; }
          window.scrollTo(0, target);
          frame = requestAnimationFrame(retry);
        };
        frame = requestAnimationFrame(retry);
      }
    }
    window.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    return () => {
      stop();
      window.removeEventListener('scroll', remember);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('wheel', stop);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
