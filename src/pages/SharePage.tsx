import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { bestRuns, getRunSamples, setCar } from '../database/repo';
import { useCrew, useLive } from '../hooks/crew';
import { useOnline } from '../hooks/misc';
import { useTracks } from '../hooks/tracks';
import { crewMessage, shareResult, unshareResult, watchResultsOf, watchTracks, type LiveResult } from '../services/crew';
import { CrewAccess } from '../components/CrewAccess';
import { IconBack, IconTrophy } from '../components/Icons';
import { Banner, EmptyState, toast } from '../components/ui';
import { drivenAt, judgeRun, lapQuality, lapsOnTrack, pickBest, resultId, testBoard, trackBoard, type CrewCar, type CrewResult, type CrewTrack, type Eligible } from '../utils/crew';
import { lapReport, runReport } from '../utils/driveReport';
import { BUILT_IN_TESTS } from '../utils/performance';
import { fmtDate } from '../utils/format';
import { byCar, carBuildKey, carWithBuild, carsFromShared } from '../utils/cars';
import { RunsWithoutCar } from '../components/CarPicker';
import { CarLine, boardTime } from './LeaderboardPage';

interface Row { board: string; name: string; car: CrewCar; entry: Eligible | null; skipped: string | null }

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
  const [closed, setClosed] = useState(false);
  const shared = useLive<LiveResult>(uid, (cb, err) => watchResultsOf(uid, cb, err));
  const tracks = useLive<CrewTrack>('tracks', watchTracks);
  const groups = useTracks();
  const sharedRows = shared?.rows;

  // Times shared before the app asked for a car: keep the car they were shared with.
  useEffect(() => {
    if (!sharedRows) return;
    void db.runs.toArray().then((runs) => Promise.all(carsFromShared(runs, sharedRows).map(({ id, car }) => setCar([{ kind: 'run', id }], car))));
  }, [sharedRows]);

  const tests = useLiveQuery(async (): Promise<Row[]> => {
    const runs = await db.runs.toArray();
    return Promise.all(BUILT_IN_TESTS.flatMap((t) => byCar(bestRuns(runs, t.id), cars).map(async ({ car, items }) => ({
      board: testBoard(t.id), name: t.name, car,
      ...(await pickBest(items, async (r) => judgeRun(r, runReport(r, await getRunSamples(r.id))?.slopePct ?? null))),
    }))));
  }, [cars]);
  const crewTracks = tracks?.rows;
  const laps = useLiveQuery(async (): Promise<Row[]> => {
    if (!crewTracks || !groups) return [];
    return Promise.all(crewTracks.flatMap((t) => byCar(lapsOnTrack(groups, t), cars).map(async ({ car, items }) => ({
      board: trackBoard(t.id), name: t.name, car,
      ...(await pickBest(items, async (l) => {
        const s = await db.trackSessions.get(l.sessionId);
        const lap = s?.laps.find((x) => x.n === l.n);
        if (!s || !lap) return { ok: false, reason: 'missing' };
        const quality = lapQuality(s, lap);
        if (quality !== 'good' && quality !== 'fair') return { ok: false, reason: 'weak GPS' };
        const slope = s.finish ? lapReport(s.points, lap, [], true)?.slopePct ?? null : null;
        if (slope != null && slope < -1) return { ok: false, reason: 'downhill' };
        return { ok: true, entry: { timeS: l.timeS, at: drivenAt(l.at), quality, uncertaintyS: null, slopePct: slope } };
      })),
    }))));
  }, [crewTracks, groups, cars]);

  if (!tests || !shared) return <div className="muted small">Checking your runs…</div>;
  const rows = [...tests, ...(laps ?? [])].filter((r) => r.entry || r.skipped);
  const sections = [...new Map(rows.map((r) => [carBuildKey(r.car), r.car])).values()];

  /** The same run on the board under another car or stage: sharing it again moves it. */
  const movedFrom = (row: Row) => shared.rows.filter((r) => r.board === row.board && r.at === row.entry?.at && carBuildKey(r.car) !== carBuildKey(row.car));
  const share = (row: Row) => {
    const result: CrewResult = { uid, username, board: row.board, ...row.entry!, car: row.car, closedVenue: true, sharedAt: Date.now() };
    // Say "shared" only once the server has accepted it. Without signal it waits on the phone.
    shareResult(result, movedFrom(row)).then(() => toast(`${row.name} shared`), (e) => toast(crewMessage(e)));
    if (!online) toast(`${row.name} will be shared when you're back online`);
  };
  const unshare = (r: CrewResult) => {
    unshareResult(r).catch((e) => toast(crewMessage(e)));
    toast('Removed from the leaderboard. The run is still on your phone.');
  };

  return (
    <>
      <RunsWithoutCar cars={cars} />
      {!rows.length ? <EmptyState icon={<IconTrophy />} title="No PBs to share yet" action={<Link className="btn btn-primary" to="/performance">Run a test</Link>}>Finish one of the built-in tests, or a lap on a track the crew owner has approved.</EmptyState> : <>
        <label className="card check-row"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /><span>The times I share were set on a closed track or drag strip, in the car shown.</span></label>
        {sections.map((car) => (
          <div key={carBuildKey(car)} className="card share-list">
            <CarLine car={car} />
            {rows.filter((r) => carBuildKey(r.car) === carBuildKey(car)).map((row) => {
              const mine = row.entry && shared.rows.find((r) => resultId(r) === resultId({ uid, board: row.board, car }));
              const same = mine && Math.abs(mine.timeS - row.entry!.timeS) < 0.0005;
              const moved = row.entry && movedFrom(row)[0];
              return (
                <div key={row.board} className="share-row">
                  <div className="grow">
                    <b>{row.name}</b>
                    {row.entry && <div className="small num">{boardTime(row.board, row.entry.timeS)} <span className="dim">· {fmtDate(row.entry.at)}</span></div>}
                    {row.skipped && <div className="tiny dim">{row.entry ? `Your quicker run can't count (${row.skipped}).` : `Your runs can't count (${row.skipped}).`}</div>}
                    {mine && !same && <div className="tiny dim">On the board now: {boardTime(row.board, mine.timeS)}</div>}
                    {moved && <div className="tiny dim">On the board now as {carWithBuild(moved.car)}. Update moves it to this car.</div>}
                  </div>
                  {row.entry && (same && !moved
                    ? <button className="btn btn-sm btn-ghost" onClick={() => unshare(mine)}>Remove</button>
                    : <button className="btn btn-sm btn-primary" disabled={!closed} onClick={() => share(row)}>{mine || moved ? 'Update' : 'Share'}</button>)}
                </div>
              );
            })}
          </div>
        ))}
        {!closed && <Banner kind="info">Tick the box above to share. Street runs don't belong on the leaderboard.</Banner>}
      </>}
    </>
  );
}
