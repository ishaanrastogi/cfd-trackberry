import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCrew, useLive } from '../hooks/crew';
import { useOnline } from '../hooks/misc';
import { Avatar, CrewPhotos, usePhoto } from '../components/Avatar';
import { crewMessage, removePhoto, unshareResult, watchBoard, watchMembers, watchResultsOf, watchTracks, type LiveResult } from '../services/crew';
import { CrewAccess } from '../components/CrewAccess';
import { Footer } from '../components/Layout';
import { IconCar, IconChevron, IconFlag, IconTrophy, IconUpload } from '../components/Icons';
import { Banner, EmptyState, Modal, QualityChip, toast } from '../components/ui';
import { BUILDS, buildLabel, carName, rankResults, slopeMeasured, testBoard, trackBoard, type Build, type CrewCar, type CrewMember, type CrewTrack, type Ranked } from '../utils/crew';
import { BUILT_IN_TESTS } from '../utils/performance';
import { fmtLapTime } from '../utils/laps';
import { fmtDate, fmtDateTime, fmtSlope } from '../utils/format';
import { fmtTrackLength } from '../utils/trackRecords';
import { safeLocal, safeSession } from '../utils/safeStorage';

type Tab = 'tests' | 'tracks' | 'crew';
const TAB_KEY = 'trackberry.board.tab';
const TEST_KEY = 'trackberry.board.test';

/** "5.82 s" for tests, "1:32.40" for laps. */
export const boardTime = (board: string, s: number) => (board.startsWith('track-') ? fmtLapTime(s) : `${s.toFixed(2)} s`);

export default function LeaderboardPage() {
  const crew = useCrew();
  const [tab, setTabState] = useState<Tab>(() => (safeSession.getItem(TAB_KEY) as Tab | null) ?? 'tests');
  const setTab = (t: Tab) => { setTabState(t); safeSession.setItem(TAB_KEY, t); };
  const member = crew.phase === 'member';
  return (
    <div className="page">
      <div>
        <div className="row-between">
          <h1 className="page-title">Leaderboard</h1>
          {member && <Link to="/account/share" className="btn btn-primary btn-sm"><IconUpload /> Share my PBs</Link>}
        </div>
        <div className="page-sub">Times from closed tracks and drag strips only. Never race on public roads.</div>
      </div>
      <CrewAccess />
      {member && <CrewPhotos>
        <div className="tabs" role="tablist">
          {(['tests', 'tracks', 'crew'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'tests' ? 'Tests' : t === 'tracks' ? 'Tracks' : 'Crew'}</button>)}
        </div>
        {tab === 'tests' && <TestBoards />}
        {tab === 'tracks' && <TrackBoards />}
        {tab === 'crew' && <CrewList />}
      </CrewPhotos>}
      <Footer />
    </div>
  );
}

function TestBoards() {
  const [testId, setTestId] = useState(() => { const s = safeSession.getItem(TEST_KEY); return BUILT_IN_TESTS.some((t) => t.id === s) ? s! : '0-100'; });
  return (
    <>
      <div className="board-pick">
        {BUILT_IN_TESTS.map((t) => <button key={t.id} className={`chip chip-select ${t.id === testId ? 'on' : ''}`} aria-pressed={t.id === testId} onClick={() => { setTestId(t.id); safeSession.setItem(TEST_KEY, t.id); }}>{t.name.replace(' km/h', '')}</button>)}
      </div>
      <Board board={testBoard(testId)} title={BUILT_IN_TESTS.find((t) => t.id === testId)!.name} />
    </>
  );
}

function TrackBoards() {
  const { isOwner } = useCrew();
  const tracks = useLive<CrewTrack>('tracks', watchTracks);
  const [id, setId] = useState<string | null>(null);
  if (!tracks) return <div className="muted small">Loading…</div>;
  if (!tracks.rows.length) return <EmptyState icon={<IconFlag />} title="No tracks yet" action={isOwner ? <Link className="btn" to="/account">Approve a track</Link> : undefined}>{isOwner ? 'Drive a lap on a closed track, give the track a name, then approve it in Account & crew.' : 'The crew owner adds the tracks that get a leaderboard.'}</EmptyState>;
  const sorted = [...tracks.rows].sort((a, b) => a.name.localeCompare(b.name));
  const track = sorted.find((t) => t.id === id) ?? sorted[0];
  return (
    <>
      <div className="board-pick">
        {sorted.map((t) => <button key={t.id} className={`chip chip-select ${t.id === track.id ? 'on' : ''}`} aria-pressed={t.id === track.id} onClick={() => setId(t.id)}>{t.name}</button>)}
      </div>
      <Board board={trackBoard(track.id)} title={[track.name, fmtTrackLength(track.lenM)].filter(Boolean).join(' · ')} />
    </>
  );
}

/** When this phone last got a board from the server, shown when there is no signal. */
const syncKey = (board: string) => `trackberry.board.synced.${board}`;

function Board({ board, title }: { board: string; title: string }) {
  const crew = useCrew();
  const online = useOnline();
  const [build, setBuild] = useState<Build | 'all'>('all');
  const [open, setOpen] = useState<Ranked | null>(null);
  const data = useLive<LiveResult>(board, (cb, err) => watchBoard(board, (v) => { if (!v.saved) safeLocal.setItem(syncKey(board), String(Date.now())); cb(v); }, err));
  const synced = Number(safeLocal.getItem(syncKey(board)));
  const ranked = rankResults(data?.rows ?? [], build);
  const waiting = new Set((data?.rows ?? []).filter((r) => r.pending).map((r) => `${r.uid}${r.car.id}${r.car.build}`));
  return (
    <div className="card">
      <div className="row-between board-head">
        <div className="card-title" style={{ margin: 0 }}>{title}</div>
        <select className="select board-filter" aria-label="Filter by build" value={build} onChange={(e) => setBuild(e.target.value as Build | 'all')}>
          <option value="all">All builds</option>
          {BUILDS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
        </select>
      </div>
      {data?.failed && <Banner kind="warn">Couldn't load the latest times.</Banner>}
      {!data ? <div className="muted small">Loading…</div>
        : !ranked.length ? <p className="small muted board-empty">{!online && data.saved ? 'No saved times on this phone. Connect to load them.' : build === 'all' ? 'No times yet. Be the first to share one.' : `No ${buildLabel(build)} times yet.`}</p>
        : <ol className="board-list">
          {ranked.map((r) => (
            <li key={`${r.uid}${r.car.id}${r.car.build}`}>
              <button className={r.uid === crew.uid ? 'me' : ''} onClick={() => setOpen(r)}>
                <span className={`board-rank num ${r.rank <= 3 ? `top${r.rank}` : ''}`}>{r.rank}</span>
                <Avatar uid={r.uid} name={r.username} />
                <span className="board-who"><b>{r.username}{r.uid === crew.uid && <small> you</small>}</b><span>{carName(r.car)} · {buildLabel(r.car.build)}{waiting.has(`${r.uid}${r.car.id}${r.car.build}`) ? ' · waiting for signal' : ''}</span></span>
                <span className="board-time num"><b>{boardTime(board, r.timeS)}</b><span>{r.gapS > 0 ? `+${r.gapS.toFixed(2)}` : 'leader'}</span></span>
              </button>
            </li>
          ))}
        </ol>}
      {!online && ranked.length > 0 && <div className="tiny dim" style={{ marginTop: 8 }}>No internet. These times were saved on this phone{synced > 0 && ` on ${fmtDateTime(synced)}`}.</div>}
      {open && <ResultModal r={open} title={title} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ResultModal({ r, title, onClose }: { r: Ranked; title: string; onClose: () => void }) {
  const crew = useCrew();
  const mine = r.uid === crew.uid;
  const remove = () => {
    unshareResult(r).catch((e) => toast(crewMessage(e)));
    toast(mine ? 'Removed from the leaderboard. The run is still on your phone.' : 'Removed from the leaderboard');
    onClose();
  };
  return (
    <Modal title={`${r.username} · ${title}`} onClose={onClose}>
      <div className="board-detail">
        <div className="row"><Avatar uid={r.uid} name={r.username} size={56} /><div className="num big">{boardTime(r.board, r.timeS)}{r.uncertaintyS != null && <small> ±{r.uncertaintyS.toFixed(2)}</small>}</div></div>
        <CarLine car={r.car} />
        <div className="row wrap"><QualityChip grade={r.quality} /><span className="chip dim">{fmtDate(r.at)}</span>
          {r.board.startsWith('test-') && <span className="chip dim">{slopeMeasured(r.slopePct) ? `Slope ${fmtSlope(r.slopePct)}` : 'Slope not measured'}</span>}</div>
      </div>
      {(mine || crew.isOwner) && <button className="btn btn-danger btn-block" style={{ marginTop: 16 }} onClick={remove}>Remove from leaderboard</button>}
    </Modal>
  );
}

export function CarLine({ car }: { car: CrewCar }) {
  const extra = [car.bhp && `${car.bhp} bhp`, car.torqueNm && `${car.torqueNm} Nm`, car.weightKg && `${car.weightKg} kg`].filter(Boolean).join(' · ');
  return <div className="car-line"><IconCar /><div><b>{carName(car)}</b><span>{buildLabel(car.build)}{extra && ` · ${extra}`}</span></div></div>;
}

function CrewList() {
  const { uid } = useCrew();
  const members = useLive<CrewMember>('members', watchMembers);
  const [open, setOpen] = useState<CrewMember | null>(null);
  if (!members) return <div className="muted small">Loading…</div>;
  return (
    <>
      <div className="list">
        {[...members.rows].sort((a, b) => a.username.localeCompare(b.username)).map((m) => (
          <button key={m.uid} className="list-item crew-item" onClick={() => setOpen(m)}>
            <Avatar uid={m.uid} name={m.username} size={40} />
            <div className="grow"><div className="li-title">{m.username}{m.uid === uid && ' (you)'}</div><div className="li-sub">{m.cars.length ? m.cars.map(carName).join(', ') : 'No car added yet'}</div></div>
            <IconChevron width={18} height={18} />
          </button>
        ))}
      </div>
      {open && <MemberModal m={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function MemberModal({ m, onClose }: { m: CrewMember; onClose: () => void }) {
  const { uid, isOwner } = useCrew();
  const hasPhoto = !!usePhoto(m.uid);
  const results = useLive<LiveResult>(m.uid, (cb, err) => watchResultsOf(m.uid, cb, err));
  const tracks = useLive<CrewTrack>('tracks', watchTracks);
  const name = (board: string) => (board.startsWith('test-') ? BUILT_IN_TESTS.find((t) => testBoard(t.id) === board)?.name : tracks?.rows.find((t) => trackBoard(t.id) === board)?.name) ?? 'Track';
  const rows = [...(results?.rows ?? [])].sort((a, b) => name(a.board).localeCompare(name(b.board), undefined, { numeric: true }) || a.timeS - b.timeS);
  return (
    <Modal title={m.username} onClose={onClose}>
      <div className="col" style={{ gap: 10 }}>
        <div className="row"><Avatar uid={m.uid} name={m.username} size={96} />
          {isOwner && m.uid !== uid && hasPhoto && <button className="btn btn-sm btn-ghost" onClick={() => { removePhoto(m.uid).then(() => toast('Picture removed'), (e) => toast(crewMessage(e))); }}>Remove picture</button>}</div>
        {m.cars.map((c) => <CarLine key={c.id} car={c} />)}
        <div className="card-title" style={{ margin: '8px 0 0' }}>Shared PBs</div>
        {!results ? <div className="muted small">Loading…</div> : !rows.length ? <EmptyState icon={<IconTrophy />} title="Nothing shared yet" /> : (
          <div className="report-splits">
            {rows.map((r) => <div key={`${r.board}${r.car.id}${r.car.build}`}><span>{name(r.board)}{m.cars.length > 1 || r.car.build !== m.cars[0]?.build ? <small className="dim"> {r.car.model} {buildLabel(r.car.build)}</small> : null}</span><span className="num"><b>{boardTime(r.board, r.timeS)}</b></span></div>)}
          </div>
        )}
      </div>
    </Modal>
  );
}
