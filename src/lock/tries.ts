// Limits wrong passcodes on this device. Saved, so reloading or reopening the page doesn't reset it.
// It stops casual guessing on the unlock screen; it can't stop someone attacking a downloaded copy of the app file.
import { safeLocal } from '../utils/safeStorage';

export const MAX_TRIES = 4;
export const LOCKOUT_MS = 30 * 60 * 1000;
const KEY = 'trackberry.lock.tries';

interface Tries { used: number; lockedAt: number | null }

function read(now: number): Tries {
  try {
    const t = JSON.parse(safeLocal.getItem(KEY) ?? '') as Tries;
    if (t.lockedAt === null) return t;
    // A lock from the "future" means the phone's clock was moved back: don't make the wait longer than it should be.
    const lockedAt = Math.min(t.lockedAt, now);
    if (now - lockedAt < LOCKOUT_MS) return { used: t.used, lockedAt };
  } catch { /* nothing saved yet */ }
  return { used: 0, lockedAt: null };
}

/** Milliseconds until the next try is allowed; 0 when it's allowed now. */
export function lockoutLeft(now = Date.now()): number {
  const { lockedAt } = read(now);
  return lockedAt === null ? 0 : lockedAt + LOCKOUT_MS - now;
}

/** Call before checking a passcode, so closing the page mid-check still counts. Returns the tries left. */
export function countTry(now = Date.now()): number {
  const used = read(now).used + 1;
  safeLocal.setItem(KEY, JSON.stringify({ used, lockedAt: used >= MAX_TRIES ? now : null } satisfies Tries));
  return Math.max(0, MAX_TRIES - used);
}

export function resetTries(): void {
  safeLocal.setItem(KEY, JSON.stringify({ used: 0, lockedAt: null } satisfies Tries));
}
