import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCrew, useLive } from '../hooks/crew';
import { useOnline } from '../hooks/misc';
import { useTracks } from '../hooks/tracks';
import { useTripRecorder } from '../hooks/tripRecorder';
import {
  approveTrack, cancelInvite, createInvite, crewMessage, deleteMyAccount, leavePhone, removeMember, removeTrack, saveCars, sendReset, watchInvites, watchMembers, watchTracks, type Invite,
} from '../services/crew';
import { CrewAccess } from '../components/CrewAccess';
import { IconBack, IconEdit, IconPlus, IconShare, IconUpload } from '../components/Icons';
import { Banner, Modal, toast } from '../components/ui';
import { BUILDS, carFromForm, matchCrewTrack, showInvite, type Build, type CarForm, type CrewCar, type CrewMember, type CrewTrack } from '../utils/crew';
import { fmtTrackLength } from '../utils/trackRecords';
import { fmtDate } from '../utils/format';
import { uid as newId } from '../utils/id';
import { CarLine } from './LeaderboardPage';
import { Avatar, CrewPhotos } from '../components/Avatar';
import { PhotoEditor } from '../components/PhotoEditor';

const act = (p: Promise<unknown>, done?: string) => p.then(() => { if (done) toast(done); }, (e) => toast(crewMessage(e)));

export default function AccountPage() {
  const crew = useCrew();
  const navigate = useNavigate();
  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow"><h1 className="page-title" style={{ fontSize: 20 }}>Account &amp; crew</h1>
          {crew.profile && <div className="page-sub">{crew.profile.username}{crew.isOwner && ' · crew owner'}</div>}</div>
      </div>
      <CrewAccess />
      {crew.phase === 'member' && <CrewPhotos>
        <PhotoEditor uid={crew.uid!} username={crew.profile!.username} />
        <Cars uid={crew.uid!} cars={crew.profile!.cars} />
        <Link to="/account/share" className="btn btn-primary btn-block"><IconUpload /> Share my PBs</Link>
        {crew.isOwner && <><Invites /><Tracks /><Members me={crew.uid!} /></>}
        <Login email={crew.email} username={crew.profile!.username} isOwner={crew.isOwner} />
      </CrewPhotos>}
    </div>
  );
}

function Cars({ uid, cars }: { uid: string; cars: CrewCar[] }) {
  const [edit, setEdit] = useState<CrewCar | 'new' | null>(null);
  const save = (next: CrewCar[]) => { void act(saveCars(uid, next)); setEdit(null); };
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row-between"><div className="card-title" style={{ margin: 0 }}>My cars</div>
        {cars.length < 5 && <button className="btn btn-sm btn-ghost" onClick={() => setEdit('new')}><IconPlus /> Add car</button>}</div>
      {!cars.length && <p className="small muted" style={{ margin: 0 }}>Add your car so your times can go on the leaderboard.</p>}
      {cars.map((c) => <div key={c.id} className="row-between"><CarLine car={c} /><button className="icon-btn" aria-label={`Edit ${c.make} ${c.model}`} onClick={() => setEdit(c)}><IconEdit /></button></div>)}
      {edit && <CarModal car={edit === 'new' ? null : edit} onClose={() => setEdit(null)}
        onSave={(car) => save(edit === 'new' ? [...cars, car] : cars.map((c) => (c.id === car.id ? car : c)))}
        onRemove={edit === 'new' ? undefined : () => save(cars.filter((c) => c.id !== edit.id))} />}
    </div>
  );
}

function CarModal({ car, onClose, onSave, onRemove }: { car: CrewCar | null; onClose: () => void; onSave: (c: CrewCar) => void; onRemove?: () => void }) {
  const [f, setF] = useState<CarForm>({ id: car?.id ?? newId('car'), make: car?.make ?? '', model: car?.model ?? '', build: car?.build ?? '', bhp: car?.bhp?.toString() ?? '', torqueNm: car?.torqueNm?.toString() ?? '', weightKg: car?.weightKg?.toString() ?? '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof CarForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = carFromForm(f);
    if ('problem' in r) setError(r.problem); else onSave(r.car);
  };
  return (
    <Modal title={car ? 'Edit car' : 'Add car'} onClose={onClose}>
      <form className="col" style={{ gap: 12 }} onSubmit={submit}>
        <div className="form-grid">
          <div className="field"><label htmlFor="c-make">Make</label><input id="c-make" className="input" maxLength={30} value={f.make} onChange={set('make')} /></div>
          <div className="field"><label htmlFor="c-model">Model</label><input id="c-model" className="input" maxLength={40} value={f.model} onChange={set('model')} /></div>
          <div className="field full"><label htmlFor="c-build">Stock or modified</label>
            <select id="c-build" className="select" value={f.build} onChange={(e) => setF({ ...f, build: e.target.value as Build })}>
              <option value="" disabled>Choose…</option>
              {BUILDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select></div>
          <div className="field"><label htmlFor="c-bhp">Bhp (optional)</label><input id="c-bhp" className="input" inputMode="decimal" value={f.bhp} onChange={set('bhp')} /></div>
          <div className="field"><label htmlFor="c-nm">Torque, Nm (optional)</label><input id="c-nm" className="input" inputMode="decimal" value={f.torqueNm} onChange={set('torqueNm')} /></div>
          <div className="field"><label htmlFor="c-kg">Weight, kg (optional)</label><input id="c-kg" className="input" inputMode="decimal" value={f.weightKg} onChange={set('weightKg')} /></div>
        </div>
        {car && <div className="tiny dim">Times you already shared keep the car details they were shared with.</div>}
        {error && <Banner kind="warn">{error}</Banner>}
        <button className="btn btn-primary btn-block" type="submit">Save car</button>
        {onRemove && <button className="btn btn-danger btn-block" type="button" onClick={onRemove}>Remove car</button>}
      </form>
    </Modal>
  );
}

function Invites() {
  const online = useOnline();
  const invites = useLive<Invite>('invites', watchInvites);
  const [busy, setBusy] = useState(false);
  const open = (invites?.rows ?? []).filter((i) => !i.usedBy).sort((a, b) => b.createdAt - a.createdAt);
  const send = async (code: string) => {
    const link = `${window.location.origin}${window.location.pathname}#/leaderboard?invite=${code}`;
    // The passcode is left out on purpose: whoever finds this message still can't open the app.
    const text = `Join my TrackBerry crew. Open ${link} and use invite code ${showInvite(code)}. You'll also need the crew passcode, which I'll send separately.`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Invite copied. Paste it in a message.'); } catch { toast(`Invite code: ${showInvite(code)}`); }
  };
  const create = async () => { setBusy(true); await act(createInvite(), 'Invite ready. Tap Send.'); setBusy(false); };
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Invites</div><button className="btn btn-sm btn-ghost" disabled={busy || !online} onClick={() => void create()}><IconPlus /> New invite</button></div>
      <p className="small muted" style={{ margin: 0 }}>Each invite works once. Send the crew passcode in a separate message.</p>
      {open.map((i) => (
        <div key={i.code} className="row-between"><div><b className="num">{showInvite(i.code)}</b><div className="tiny dim">Made {fmtDate(i.createdAt)}, not used yet</div></div>
          <div className="row"><button className="btn btn-sm" onClick={() => void send(i.code)}><IconShare /> Send</button><button className="btn btn-sm btn-ghost" onClick={() => void act(cancelInvite(i.code), 'Invite cancelled')}>Cancel</button></div></div>
      ))}
    </div>
  );
}

function Tracks() {
  const approved = useLive<CrewTrack>('tracks', watchTracks);
  const mine = useTracks() ?? [];
  const [confirm, setConfirm] = useState<CrewTrack | null>(null);
  if (!approved) return null;
  const candidates = mine.filter((g) => g.name && !matchCrewTrack(approved.rows, g));
  const unnamed = mine.some((g) => !g.name);
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="card-title" style={{ margin: 0 }}>Leaderboard tracks</div>
      <p className="small muted" style={{ margin: 0 }}>Approve closed tracks only. The crew can see where an approved track's start line is.</p>
      {approved.rows.map((t) => <div key={t.id} className="row-between"><div><b>{t.name}</b><div className="tiny dim">{fmtTrackLength(t.lenM)}</div></div><button className="btn btn-sm btn-ghost" onClick={() => setConfirm(t)}>Remove</button></div>)}
      {candidates.map((g) => <div key={g.key} className="row-between"><div><b>{g.name}</b><div className="tiny dim">{fmtTrackLength(g.lenM)} · on this phone</div></div><button className="btn btn-sm" onClick={() => void act(approveTrack({ name: g.name, gate: g.gate, finish: g.finish, lenM: g.lenM }), `${g.name} has a leaderboard now`)}>Approve</button></div>)}
      {!candidates.length && <div className="tiny dim">{unnamed ? 'Name a track in History › Bests and it appears here.' : 'Tracks you drive and name appear here.'}</div>}
      {confirm && <Confirm title={`Remove ${confirm.name}?`} text="Its leaderboard and every time on it are deleted for the whole crew. Laps on people's phones are kept." action="Remove track" onClose={() => setConfirm(null)} onYes={() => act(removeTrack(confirm.id), 'Track removed')} />}
    </div>
  );
}

function Members({ me }: { me: string }) {
  const members = useLive<CrewMember>('members', watchMembers);
  const [confirm, setConfirm] = useState<CrewMember | null>(null);
  const others = (members?.rows ?? []).filter((m) => m.uid !== me).sort((a, b) => a.username.localeCompare(b.username));
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="card-title" style={{ margin: 0 }}>Members</div>
      {!others.length && <p className="small muted" style={{ margin: 0 }}>Nobody has joined yet. Send your first invite above.</p>}
      {others.map((m) => <div key={m.uid} className="row-between"><div className="row"><Avatar uid={m.uid} name={m.username} /><div><b>{m.username}</b><div className="tiny dim">Joined {fmtDate(m.joinedAt)}</div></div></div><button className="btn btn-sm btn-ghost" onClick={() => setConfirm(m)}>Remove</button></div>)}
      {confirm && <Confirm title={`Remove ${confirm.username}?`} text="They lose access to the leaderboard and their shared times are deleted. Runs on their own phone are kept. They need a new invite to come back." action="Remove member" onClose={() => setConfirm(null)} onYes={() => act(removeMember(confirm), 'Member removed')} />}
    </div>
  );
}

function Confirm({ title, text, action, onClose, onYes }: { title: string; text: string; action: string; onClose: () => void; onYes: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <p className="small muted">{text}</p>
      <div className="row" style={{ marginTop: 14 }}><button className="btn grow" onClick={onClose}>Cancel</button><button className="btn btn-danger grow" disabled={busy} onClick={() => { setBusy(true); void onYes().then(onClose); }}>{action}</button></div>
    </Modal>
  );
}

function Login({ email, username, isOwner }: { email: string | null; username: string; isOwner: boolean }) {
  const online = useOnline();
  const rec = useTripRecorder();
  const recording = rec.state === 'recording' || rec.state === 'paused';
  const [dialog, setDialog] = useState<'out' | 'delete' | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remove = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await deleteMyAccount(password, username); } catch (err) { setError(crewMessage(err)); setBusy(false); }
  };
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="card-title" style={{ margin: 0 }}>Login</div>
      {email && <div className="small muted">{email} (only you can see this)</div>}
      {/* Both reload the app, which would end a recording. */}
      <button className="btn btn-block" disabled={!email || !online} onClick={() => void act(sendReset(email!), 'Check your email for a link to change your password')}>Change password</button>
      <button className="btn btn-block" disabled={recording} onClick={() => setDialog('out')}>Sign out</button>
      {!isOwner && <button className="btn btn-danger btn-block" disabled={recording || !online} onClick={() => setDialog('delete')}>Delete my account</button>}
      {recording && <div className="tiny dim">End your trip first to sign out.</div>}
      {dialog === 'out' && <Confirm title="Sign out?" text={`Your trips, runs and laps stay on this phone. You need internet to sign back in.${online ? '' : ' You are offline: times waiting to be shared will be lost.'}`} action="Sign out" onClose={() => setDialog(null)} onYes={() => act(leavePhone())} />}
      {dialog === 'delete' && (
        <Modal title="Delete my account?" onClose={() => setDialog(null)}>
          <form className="col" style={{ gap: 12 }} onSubmit={(e) => void remove(e)}>
            <p className="small muted" style={{ margin: 0 }}>This removes your username, picture, cars and shared times for good. Trips, runs and laps on this phone are kept.</p>
            <div className="field"><label htmlFor="del-pass">Your password</label><input id="del-pass" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            {error && <Banner kind="danger">{error}</Banner>}
            <button className="btn btn-danger btn-block" type="submit" disabled={busy}>Delete my account</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
