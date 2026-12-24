import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { bestRuns, getRunSamples } from '../database/repo';
import { useCrew, useLive } from '../hooks/crew';
import { useOnline } from '../hooks/misc';
import { useTracks } from '../hooks/tracks';
import { crewMessage, shareResult, unshareResult, watchResultsOf, watchTracks, type LiveResult } from '../services/crew';
import { CrewAccess } from '../components/CrewAccess';
import { IconBack, IconTrophy } from '../components/Icons';
import { Banner, EmptyState, toast } from '../components/ui';
import { buildLabel, carName, drivenAt, judgeRun, lapQuality, lapsOnTrack, pickBest, resultId, testBoard, trackBoard, type CrewCar, type CrewResult, type CrewTrack, type Eligible } from '../utils/crew';
import { lapReport, runReport } from '../utils/driveReport';
import { BUILT_IN_TESTS } from '../utils/performance';
import { fmtDate } from '../utils/format';
import { boardTime } from './LeaderboardPage';

interface Row { board: string; name: string; entry: Eligible | null; skipped: string | null }

/** Pick which PBs on this phone go to the crew. Nothing is sent without a tap and the closed-venue tick. */
export default function SharePage() {
  const crew = useCrew();
  const navigate = useNavigate();
  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow"><h1 className="page-title" style={{ fontSize: 20 }}>Share my PBs</h1><div className="page-sub">The crew sees the time, date and car. Maps and routes stay on this phone.</div></div>
      </div>
      {crew.phase !== 'member' ? <CrewAccess />
        : !crew.profile!.cars.length ? <EmptyState icon={<IconTrophy />} title="Add your car first" action={<Link className="btn btn-primary" to="/account">Add my car</Link>}>Every time on the leaderboard shows the car it was set in.</EmptyState>
        : <ShareList uid={crew.uid!} username={crew.profile!.username} cars={crew.profile!.cars} />}
    </div>
  );
}

function ShareList({ uid, username, cars }: { uid: string; username: string; cars: CrewCar[] }) {
  const online = useOnline();
  const [carId, setCarId] = useState(cars[0].id);
  const [closed, setClosed] = useState(false);
  const car = cars.find((c) => c.id === carId) ?? cars[0];
  const shared = useLive<LiveResult>(uid, (cb, err) => watchResultsOf(uid, cb, err));
  const tracks = useLive<CrewTrack>('tracks', watchTracks);
  const groups = useTracks();

  // A run already shared with another car, or before an upgrade, must not be offered again as this one.
  const elsewhere = (shared?.rows ?? []).filter((r) => r.car.id !== car.id || r.car.build !== car.build).map((r) => `${r.board}@${r.at}`).sort().join();
  const isElsewhere = (board: string, at: number) => elsewhere.split(',').includes(`${board}@${drivenAt(at)}`);
  const taken = { ok: false, reason: 'already shared with another car or build' } as const;

  const tests = useLiveQuery(async (): Promise<Row[]> => {
    const runs = await db.runs.toArray();
    return Promise.all(BUILT_IN_TESTS.map(async (t) => ({
      board: testBoard(t.id), name: t.name,
      ...(await pickBest(bestRuns(runs, t.id), async (r) => (isElsewhere(testBoard(t.id), r.startedAt) ? taken : judgeRun(r, runReport(r, await getRunSamples(r.id))?.slopePct ?? null)))),
    })));
  }, [elsewhere]);
  const crewTracks = tracks?.rows;
  const laps = useLiveQuery(async (): Promise<Row[]> => {
    if (!crewTracks || !groups) return [];
    return Promise.all(crewTracks.map(async (t) => ({
      board: trackBoard(t.id), name: t.name,
      ...(await pickBest(lapsOnTrack(groups, t), async (l) => {
        if (isElsewhere(trackBoard(t.id), l.at)) return taken;
        const s = await db.trackSessions.get(l.sessionId);
        const lap = s?.laps.find((x) => x.n === l.n);
        if (!s || !lap) return { ok: false, reason: 'missing' };
        const quality = lapQuality(s, lap);
        if (quality !== 'good' && quality !== 'fair') return { ok: false, reason: 'weak GPS' };
        const slope = s.finish ? lapReport(s.points, lap, [], true)?.slopePct ?? null : null;
        if (slope != null && slope < -1) return { ok: false, reason: 'downhill' };
        return { ok: true, entry: { timeS: l.timeS, at: drivenAt(l.at), quality, uncertaintyS: null, slopePct: slope } };
      })),
    })));
  }, [crewTracks, groups, elsewhere]);

  if (!tests || !shared) return <div className="muted small">Checking your runs…</div>;
  const rows = [...tests, ...(laps ?? [])].filter((r) => r.entry || r.skipped);
  if (!rows.length) return <EmptyState icon={<IconTrophy />} title="No PBs on this phone yet" action={<Link className="btn btn-primary" to="/performance">Run a test</Link>}>Finish one of the built-in tests, or a lap on a track the crew owner has approved.</EmptyState>;

  const toResult = (row: Row): CrewResult => ({ uid, username, board: row.board, ...row.entry!, car, closedVenue: true, sharedAt: Date.now() });
  const share = (row: Row) => {
    // Say "shared" only once the server has accepted it. Without signal it waits on the phone.
    shareResult(toResult(row)).then(() => toast(`${row.name} shared`), (e) => toast(crewMessage(e)));
    if (!online) toast(`${row.name} will be shared when you're back online`);
  };
  const unshare = (r: CrewResult) => {
    unshareResult(r).catch((e) => toast(crewMessage(e)));
    toast('Removed from the leaderboard. The run is still on your phone.');
  };

  return (
    <>
      <div className="card col" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="sh-car">Car these times were set in</label>
          <select id="sh-car" className="select" value={car.id} onChange={(e) => { setCarId(e.target.value); setClosed(false); }}>
            {cars.map((c) => <option key={c.id} value={c.id}>{carName(c)} · {buildLabel(c.build)}</option>)}
          </select></div>
        <label className="check-row"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /><span>The times I share were set on a closed track or drag strip, in this car.</span></label>
      </div>
      <div className="card share-list">
        {rows.map((row) => {
          const mine = row.entry && shared.rows.find((r) => resultId(r) === resultId({ uid, board: row.board, car }));
          const same = mine && Math.abs(mine.timeS - row.entry!.timeS) < 0.0005;
          return (
            <div key={row.board} className="share-row">
              <div className="grow">
                <b>{row.name}</b>
                {row.entry && <div className="small num">{boardTime(row.board, row.entry.timeS)} <span className="dim">· {fmtDate(row.entry.at)}</span></div>}
                {row.skipped && <div className="tiny dim">{row.entry ? `Your quicker run can't count (${row.skipped}).` : `Your runs can't count (${row.skipped}).`}</div>}
                {mine && !same && <div className="tiny dim">On the board now: {boardTime(row.board, mine.timeS)}</div>}
              </div>
              {row.entry && (same
                ? <button className="btn btn-sm btn-ghost" onClick={() => unshare(mine)}>Remove</button>
                : <button className="btn btn-sm btn-primary" disabled={!closed} onClick={() => share(row)}>{mine ? 'Update' : 'Share'}</button>)}
            </div>
          );
        })}
      </div>
      {!closed && <Banner kind="info">Tick the box above to share. Street runs don't belong on the leaderboard.</Banner>}
    </>
  );
}
