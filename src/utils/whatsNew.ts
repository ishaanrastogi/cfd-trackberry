import { safeLocal } from './safeStorage';

const DAY = 24 * 3600_000;

export interface UpdateNotice {
  /** Change this for every new announcement: each phone counts its days per id. */
  id: string;
  title: string;
  /** The small label on the bar. Default: New. */
  tag?: string;
  /** One line for the bar at the top of the app. */
  short: string;
  items: { title: string; text: string }[];
  /** How long each phone shows it, counted from the first time it opens the update. */
  days: number;
  /** Phones that first open the app after this moment never see it. */
  offerUntil: number;
}

const seenKey = (n: UpdateNotice) => `trackberry.notice.${n.id}.firstSeen`;
const closedKey = (n: UpdateNotice) => `trackberry.notice.${n.id}.closed`;

/** True while the notice should show on this phone. The first call starts its countdown. */
export function noticeActive(n: UpdateNotice, now = Date.now()): boolean {
  if (safeLocal.getItem(closedKey(n)) === '1') return false;
  const saved = safeLocal.getItem(seenKey(n));
  let first = saved === null ? NaN : Number(saved);
  // A start in the future means the phone's clock was wrong back then: count from now instead.
  if (!Number.isFinite(first) || first > now) {
    if (now > n.offerUntil) return false;
    first = now;
    safeLocal.setItem(seenKey(n), String(first));
  }
  return now - first < n.days * DAY;
}

export function closeNotice(n: UpdateNotice): void {
  safeLocal.setItem(closedKey(n), '1');
}
