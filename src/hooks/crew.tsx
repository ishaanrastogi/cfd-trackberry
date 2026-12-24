import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { CREW } from '../services/config';
import { watchProfile, watchUser, type Live } from '../services/crew';
import { safeLocal } from '../utils/safeStorage';
import type { CrewProfile } from '../utils/crew';

export type CrewPhase =
  | 'off' // not set up in this build
  | 'loading'
  | 'signedOut'
  | 'joining' // has a login, but no crew profile (yet, or any more)
  | 'member';
interface CrewState { phase: CrewPhase; uid: string | null; email: string | null; profile: CrewProfile | null; isOwner: boolean }

const KEY = 'trackberry.crew.member';
function readSaved(): { uid: string; profile: CrewProfile } | null {
  try { return JSON.parse(safeLocal.getItem(KEY) ?? 'null'); } catch { return null; }
}

const Ctx = createContext<CrewState>({ phase: 'off', uid: null, email: null, profile: null, isOwner: false });
export const useCrew = () => useContext(Ctx);

/**
 * Who is signed in. The last known member is remembered on the phone, so without signal (or while Firebase is
 * starting) the app opens as it did before; only a definite answer from the server changes that.
 */
export function CrewProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<{ uid: string; value: CrewProfile | null } | null>(() => {
    const s = CREW ? readSaved() : null;
    return s && { uid: s.uid, value: s.profile };
  });

  useEffect(() => {
    if (!CREW) return;
    return watchUser((u) => {
      setUser(u);
      if (!u) { safeLocal.setItem(KEY, 'null'); setProfile(null); }
    });
  }, []);
  const userId = user?.uid;
  useEffect(() => {
    if (!userId) return;
    return watchProfile(userId, (value, sure) => {
      // A profile that is still being created isn't a membership yet: the server would refuse the leaderboard.
      if (!sure && readSaved()?.uid !== userId) return;
      if (!sure && !value) return;
      safeLocal.setItem(KEY, JSON.stringify(value && { uid: userId, profile: value }));
      setProfile({ uid: userId, value });
    }, () => undefined);
  }, [userId]);

  const state = useMemo<CrewState>(() => {
    const uid = user === undefined ? profile?.uid ?? null : user?.uid ?? null;
    const known = profile && profile.uid === uid ? profile : null;
    const phase: CrewPhase = !CREW ? 'off'
      : known?.value ? 'member'
      : user === undefined ? 'loading'
      : user === null ? 'signedOut'
      : known ? 'joining' : 'loading';
    return { phase, uid, email: user?.email ?? null, profile: known?.value ?? null, isOwner: !!CREW && uid === CREW.ownerUid };
  }, [user, profile]);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

/** Subscribes to a live list. `watch` may be null to wait; `key` says when to subscribe again. */
export function useLive<T>(key: string | null, watch: (cb: (v: Live<T>) => void, err: (e: Error) => void) => () => void): (Live<T> & { failed: boolean }) | null {
  const [state, setState] = useState<{ key: string; v: Live<T>; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let retry = 0;
    const stop = watch(
      (v) => setState({ key, v, failed: false }),
      () => {
        setState((s) => ({ key, v: s?.key === key ? s.v : { rows: [], saved: true }, failed: true }));
        retry = window.setTimeout(() => setAttempt((n) => n + 1), 10_000); // an error ends the subscription for good
      },
    );
    return () => { window.clearTimeout(retry); stop(); };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  return state && state.key === key ? { ...state.v, failed: state.failed } : null;
}
