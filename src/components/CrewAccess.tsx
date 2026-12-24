import { useState, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { CREW_REQUIRED } from '../services/config';
import { createLogin, crewMessage, joinCrew, leavePhone, sendReset, signIn } from '../services/crew';
import { useCrew } from '../hooks/crew';
import { useTripRecorder } from '../hooks/tripRecorder';
import { cleanInvite, showInvite, usernameProblem } from '../utils/crew';
import { ExportZip } from './ExportZip';
import { Banner, Segmented, toast } from './ui';

/** An invite code from a link such as …/#/leaderboard?invite=ABCDE23456 */
function useInviteFromLink(): string {
  const code = cleanInvite(new URLSearchParams(useLocation().search).get('invite') ?? '');
  return code.length === 10 ? showInvite(code) : '';
}

/** Sign in, join with an invite, or finish joining. Shows nothing once someone is a member. */
export function CrewAccess() {
  const crew = useCrew();
  const invited = useInviteFromLink();
  const [tab, setTab] = useState<'in' | 'join'>(invited ? 'join' : 'in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [invite, setInvite] = useState(invited);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (crew.phase === 'member' || crew.phase === 'off') return null;
  if (crew.phase === 'loading') return <div className="card small muted">Checking your account…</div>;

  const finishing = crew.phase === 'joining';
  const joining = finishing || tab === 'join';
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setInfo(null);
    try { await fn(); } catch (e) { setError(crewMessage(e)); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      if (!joining) { await signIn(email, password); return; }
      const bad = usernameProblem(username.trim());
      if (bad) { setError(bad); return; }
      if (!finishing) await createLogin(email, password);
      await joinCrew(username.trim(), invite);
      toast(`Welcome to the crew, ${username.trim()}`);
    });
  };

  return (
    <form className="card col crew-form" onSubmit={submit}>
      {finishing ? (
        <div>
          <div className="card-title" style={{ margin: 0 }}>{crew.isOwner ? 'Pick your username' : 'Finish joining'}</div>
          <p className="small muted" style={{ marginTop: 6 }}>Signed in as {crew.email}. {crew.isOwner ? 'You own this crew, so you don’t need an invite.' : 'You need an invite code from the crew owner to see the leaderboard.'}</p>
        </div>
      ) : (
        <Segmented ariaLabel="Sign in or join" value={tab} onChange={(t) => { setTab(t); setError(null); }} options={[{ value: 'in', label: 'Sign in' }, { value: 'join', label: 'Join with invite' }]} />
      )}
      {joining && !crew.isOwner && (
        <div className="field"><label htmlFor="cr-invite">Invite code</label>
          <input id="cr-invite" className="input" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="ABCDE-23456" required value={invite} onChange={(e) => setInvite(e.target.value)} /></div>
      )}
      {joining && (
        <div className="field"><label htmlFor="cr-name">Username</label>
          <input id="cr-name" className="input" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={16} required value={username} onChange={(e) => setUsername(e.target.value)} />
          <div className="help">This is what the crew sees. It can't be changed later.</div></div>
      )}
      {!finishing && <>
        <div className="field"><label htmlFor="cr-email">Email</label>
          <input id="cr-email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {joining && <div className="help">Only for signing in and resetting your password. The crew can't see it.</div>}</div>
        <div className="field"><label htmlFor="cr-pass">Password</label>
          <input id="cr-pass" className="input" type="password" autoComplete={joining ? 'new-password' : 'current-password'} minLength={joining ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} />
          {joining && <div className="help">At least 8 characters, and not the crew passcode.</div>}</div>
      </>}
      {error && <Banner kind="danger">{error}</Banner>}
      {info && <Banner kind="ok">{info}</Banner>}
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? 'One moment…' : joining ? 'Join the crew' : 'Sign in'}</button>
      {!joining && <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => void act(async () => { await sendReset(email); setInfo('If that email has an account, a reset link is on its way. Check spam too.'); })}>Forgot password</button>}
      {finishing && <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => void act(leavePhone)}>Use a different account</button>}
    </form>
  );
}

/** Once accounts are required: the app behind a sign-in. Never closes on a trip being recorded. */
export function CrewGate({ children }: { children: ReactNode }) {
  const { phase } = useCrew();
  const rec = useTripRecorder();
  const recording = rec.state === 'recording' || rec.state === 'paused';
  if (!CREW_REQUIRED || phase === 'member' || recording) return <>{children}</>;
  return (
    <main className="page crew-gate">
      <img className="crew-wordmark" src={`${import.meta.env.BASE_URL}trackberry-logo.webp`} alt="CFD TRACKBERRY" width={960} height={287} />
      <CrewAccess />
      <div className="card col">
        <div className="small muted">Your trips, runs and laps are still on this phone. You can save a copy without signing in.</div>
        <ExportZip label="Export my data (zip)" prepare={async (m, progress) => { const r = await m.exportAll(progress); return { ...r, note: `${r.counts.trips} trips, ${r.counts.track} track sessions, ${r.counts.runs} test runs` }; }} />
      </div>
    </main>
  );
}
