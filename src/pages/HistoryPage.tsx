import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { bestRuns, deleteTrip, personalBest } from '../database/repo';
import { useTracks } from '../hooks/tracks';
import { BestList, runRows } from '../components/DriveReport';
import { TrackBestCard } from '../components/TrackBestCard';
import { trackLabel, type TrackGroup } from '../utils/trackRecords';
import { RunsWithoutCar } from '../components/CarPicker';
import { useCars } from '../hooks/cars';
import { carIdOf, carIds, carLabel, carWithBuild, ofCar, tracksOfCar } from '../utils/cars';
import { buildLabel, carName, type CrewCar } from '../utils/crew';
import { useSettings } from '../hooks/settings';
import { BarChart, XYChart } from '../components/Charts';
import { Banner, EmptyState, QualityChip, Tile, toast } from '../components/ui';
import { IconDownload, IconFlag, IconHistory, IconRoute, IconTrophy } from '../components/Icons';
import { BUILT_IN_TESTS } from '../utils/performance';
import { fmtLapTime } from '../utils/laps';
import { fmtDate, fmtDateTime, fmtDistance, fmtDuration, fmtSpeed } from '../utils/format';
import { downloadText, toCsv } from '../utils/csv';
import type { PerformanceRun } from '../types';
import { Footer } from '../components/Layout';

type Tab = 'bests' | 'trips' | 'track' | 'runs' | 'analytics';

export default function HistoryPage() {
  const [tab, setTab] = useState<Tab>('trips');
  const [testFilter, setTestFilter] = useState<string>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const trips = useLiveQuery(() => db.trips.orderBy('startedAt').reverse().toArray(), []);
  const sessions = useLiveQuery(() => db.trackSessions.orderBy('startedAt').reverse().toArray(), []);
  const runs = useLiveQuery(() => db.runs.orderBy('startedAt').reverse().toArray(), []);
  const customDefs = useLiveQuery(() => db.testDefinitions.toArray(), []) ?? [];
  const tests = [...BUILT_IN_TESTS, ...customDefs];
  const tracks = useTracks();
  const { cars } = useCars();
  const [carFilter, setCarFilter] = useState('all');
  const everything = useMemo(() => [...(runs ?? []), ...(sessions ?? [])], [runs, sessions]);
  const ids = carIds(everything, cars);
  const inCar = (x: { car?: CrewCar }) => carFilter === 'all' || String(carIdOf(x, cars)) === carFilter;

  const inRange = (ts: number) => {
    if (from && ts < new Date(from + 'T00:00:00').getTime()) return false;
    if (to && ts > new Date(to + 'T23:59:59').getTime()) return false;
    return true;
  };
  const drafts = (trips ?? []).filter((t) => t.notes === '__draft__');
  const fTrips = (trips ?? []).filter((t) => t.notes !== '__draft__' && inRange(t.startedAt));
  const fSessions = (sessions ?? []).filter((x) => inRange(x.startedAt) && inCar(x));
  const fRuns = (runs ?? []).filter((r) => inRange(r.startedAt) && inCar(r) && (testFilter === 'all' || r.testId === testFilter));

  const exportRuns = (format: 'csv' | 'json') => {
    if (!fRuns.length) { toast('No runs to export'); return; }
    if (format === 'json') {
      downloadText(JSON.stringify({ app: "CFD TRACKBERRY", exportedAt: new Date().toISOString(), runs: fRuns }, null, 2), `trackberry-runs-${Date.now()}.json`, 'application/json');
    } else {
      const rows = fRuns.map((r) => ({
        date: new Date(r.startedAt).toISOString(), test: r.testName, car: r.car ? carName(r.car) : '', build: r.car ? buildLabel(r.car.build) : '', mode: r.mode, completed: r.result.completed,
        elapsed_s: r.result.elapsedS?.toFixed(3) ?? '', start_kmh: r.result.startSpeedKmh?.toFixed(1) ?? '', end_kmh: r.result.endSpeedKmh?.toFixed(1) ?? '',
        distance_m: r.result.distanceM?.toFixed(1) ?? '', trap_kmh: r.result.trapSpeedKmh?.toFixed(1) ?? '', peak_kmh: r.result.peakSpeedKmh?.toFixed(1) ?? '',
        avg_accel_g: r.result.avgAccelMs2 != null ? (r.result.avgAccelMs2 / 9.80665).toFixed(3) : '', peak_accel_g: r.result.peakAccelMs2 != null ? (r.result.peakAccelMs2 / 9.80665).toFixed(3) : '',
        start_estimated: r.result.startEstimated, end_estimated: r.result.endEstimated, quality: r.result.quality.grade, quality_score: r.result.quality.score,
        avg_accuracy_m: r.result.quality.avgAccuracy.toFixed(1), avg_interval_s: r.result.quality.avgIntervalS.toFixed(3), max_gap_s: r.result.quality.maxGapS.toFixed(3),
        samples: r.result.quality.sampleCount, issues: r.result.quality.issues.join(' | '), failure: r.result.failureReason ?? '',
      }));
      downloadText(toCsv(rows), `trackberry-runs-${Date.now()}.csv`, 'text/csv');
    }
  };
  const exportTrips = (format: 'csv' | 'json') => {
    if (!fTrips.length) { toast('No trips to export'); return; }
    if (format === 'json') downloadText(JSON.stringify({ app: "CFD TRACKBERRY", trips: fTrips }, null, 2), `trackberry-trips-${Date.now()}.json`, 'application/json');
    else downloadText(toCsv(fTrips.map((t) => ({ name: t.name, started: new Date(t.startedAt).toISOString(), ended: new Date(t.endedAt).toISOString(), duration_s: t.durationS.toFixed(0), distance_km: (t.distanceM / 1000).toFixed(3), avg_kmh: (t.avgSpeed * 3.6).toFixed(1), max_kmh: (t.maxSpeed * 3.6).toFixed(1), samples: t.sampleCount, gaps: t.gapCount }))), `trackberry-trips-${Date.now()}.csv`, 'text/csv');
  };

  return (
    <div className="page">
      <div>
        <h1 className="page-title">History</h1>
        <div className="page-sub">Trips, performance runs and analytics — stored on this device.</div>
      </div>
      <div className="tabs" role="tablist">
        {(['trips', 'bests', 'track', 'runs', 'analytics'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'bests' ? 'Bests' : t === 'trips' ? `Trips (${fTrips.length})` : t === 'track' ? `Track (${fSessions.length})` : t === 'runs' ? `Runs (${fRuns.length})` : 'Analytics'}</button>)}
      </div>

      {tab !== 'bests' && <details className="more">
        <summary>Filters{testFilter !== 'all' || carFilter !== 'all' || from || to ? ' · on' : ''}</summary>
        <div className="more-body form-grid">
        <div className="field full"><label>Test type</label>
          <select className="select" value={testFilter} onChange={(e) => setTestFilter(e.target.value)} disabled={tab === 'trips' || tab === 'track'}>
            <option value="all">All tests</option>
            {tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        {ids.length > 1 && <div className="field full"><label>Car</label>
          <select className="select" aria-label="Car" value={carFilter} onChange={(e) => setCarFilter(e.target.value)} disabled={tab === 'trips'}>
            <option value="all">All cars</option>
            {ids.map((id) => <option key={String(id)} value={String(id)}>{carLabel(id, everything, cars)}</option>)}
          </select>
        </div>}
        <div className="field"><label>From</label><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label>To</label><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </details>}

      {drafts.length > 0 && tab === 'trips' && (
        <Banner kind="warn">
          {drafts.length} interrupted recording(s) were recovered.
          {drafts.map((d) => (
            <div key={d.id} className="row" style={{ marginTop: 6 }}>
              <span className="grow small">{fmtDateTime(d.startedAt)} · {fmtDistance(d.distanceM, 'km')}</span>
              <button className="btn btn-sm" onClick={async () => { await db.trips.update(d.id, { notes: '', name: `Recovered drive ${fmtDateTime(d.startedAt)}` }); toast('Trip recovered'); }}>Keep</button>
              <button className="btn btn-sm btn-danger" onClick={async () => { await deleteTrip(d.id); }}>Discard</button>
            </div>
          ))}
        </Banner>
      )}

      {tab === 'trips' && <TripsList trips={fTrips} onExport={exportTrips} />}
      {tab === 'bests' && <><RunsWithoutCar cars={cars} /><Bests runs={runs} tracks={tracks} cars={cars} /></>}
      {tab === 'track' && <SessionsList sessions={fSessions} tracks={tracks ?? []} cars={cars} />}
      {tab === 'runs' && <RunsList runs={fRuns} allRuns={runs ?? []} cars={cars} onExport={exportRuns} />}
      {tab === 'analytics' && <Analytics cars={cars} runs={fRuns} testFilter={testFilter} tests={tests} />}
      <Footer />
    </div>
  );
}

/** Personal bests: every test you've completed and every track you've driven, for each car. */
function Bests({ runs, tracks, cars }: { runs: PerformanceRun[] | undefined; tracks: TrackGroup[] | undefined; cars: CrewCar[] }) {
  if (!runs || !tracks) return <div className="muted">Loading…</div>;
  // Built from the runs themselves, so a deleted custom test keeps its records.
  const testIds = [...new Set([...BUILT_IN_TESTS.map((t) => t.id), ...runs.map((r) => r.testId)])];
  const all = [...runs, ...tracks.flatMap((g) => g.laps)];
  const ids = carIds(all, cars);
  const byTest = ids.flatMap((car) => testIds.map((id) => ({ id, car, best: bestRuns(ofCar(runs, cars, car), id) }))).filter((x) => x.best.length);
  const label = (car: string | null) => (ids.length > 1 ? carLabel(car, all, cars) : null);
  if (!byTest.length && !tracks.length) return <EmptyState icon={<IconTrophy />} title="No personal bests yet" action={<Link className="btn btn-primary" to="/performance">Run a test</Link>}>Complete a test or a lap on the Track tab. Your best times are kept here for every test and every track.</EmptyState>;
  return (
    <>
      {byTest.map(({ id, car, best }) => (
        <div key={`${car}-${id}`} className="card">
          {label(car) && <div className="small muted">{label(car)}</div>}
          <div className="row-between"><div className="card-title" style={{ margin: 0 }}>{best[0].testName}</div><span className="small muted">{best.length} run{best.length === 1 ? '' : 's'}</span></div>
          <BestList rows={runRows(best)} />
        </div>
      ))}
      {ids.flatMap((car) => tracksOfCar(tracks, cars, car).map((g) => <TrackBestCard key={`${car}-${g.key}`} track={g} car={label(car)} />))}
    </>
  );
}

function SessionsList({ sessions, tracks, cars }: { sessions: import('../types').TrackSession[]; tracks: TrackGroup[]; cars: CrewCar[] }) {
  const { settings } = useSettings();
  if (!sessions.length) return <EmptyState icon={<IconFlag />} title="No track sessions yet" action={<Link className="btn btn-primary" to="/track">Open Track</Link>}>Set a start/finish line on the Track tab. Every lap is saved here with a map of your line.</EmptyState>;
  return (
    <div className="list">
      {sessions.map((x) => {
        const track = tracks.find((g) => g.sessionIds.includes(x.id));
        const isPb = tracksOfCar(tracks, cars, carIdOf(x, cars)).some((g) => g.laps[0].sessionId === x.id);
        const top = x.points.reduce((m, p) => Math.max(m, p.speed), 0);
        return (
          <Link key={x.id} to={`/history/track/${x.id}`} className="list-item">
            <IconFlag width={22} height={22} className="red" />
            <div className="grow">
              <div className="li-title">{fmtDateTime(x.startedAt)}</div>
              {track?.name && <div className="li-sub">{trackLabel(track)}</div>}
              {x.car && <div className="li-sub">{carWithBuild(x.car)}</div>}
              <div className="li-sub num">{x.laps.length} lap{x.laps.length === 1 ? '' : 's'} · top {fmtSpeed(top, settings.speedUnit)}</div>
            </div>
            <div className="li-right">
              <div className="num" style={{ fontWeight: 800 }}>{fmtLapTime(x.bestLapS)}</div>
              {isPb ? <span className="pb-badge">PB</span> : <div className="tiny dim">best lap</div>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function TripsList({ trips, onExport }: { trips: import('../types').Trip[]; onExport: (f: 'csv' | 'json') => void }) {
  const { settings } = useSettings();
  if (!trips.length) return <EmptyState icon={<IconRoute />} title="No trips yet" action={<Link className="btn btn-primary" to="/live">Go to Live</Link>}>Tap START TRIP on the Live screen to record distance, time, average and maximum speed with your route.</EmptyState>;
  const total = trips.reduce((s, t) => s + t.distanceM, 0);
  const time = trips.reduce((s, t) => s + t.durationS, 0);
  return (
    <>
      <div className="tiles three">
        <Tile label="Distance" value={fmtDistance(total, settings.distanceUnit, 1)} />
        <Tile label="Drive time" value={fmtDuration(time)} />
        <Tile label="Top speed" value={fmtSpeed(Math.max(...trips.map((t) => t.maxSpeed)), settings.speedUnit)} />
      </div>
      <div className="row"><button className="btn btn-sm" onClick={() => onExport('csv')}><IconDownload /> CSV</button><button className="btn btn-sm" onClick={() => onExport('json')}><IconDownload /> JSON</button></div>
      <div className="list">
        {trips.map((t) => (
          <Link key={t.id} to={`/history/trip/${t.id}`} className="list-item">
            <IconRoute width={22} height={22} className="red" />
            <div className="grow">
              <div className="li-title">{t.name}</div>
              <div className="li-sub">{fmtDateTime(t.startedAt)}</div>
              <div className="li-sub num">{fmtDuration(t.durationS)} · avg {fmtSpeed(t.avgSpeed, settings.speedUnit)} · max {fmtSpeed(t.maxSpeed, settings.speedUnit)}</div>
            </div>
            <div className="li-right num" style={{ fontWeight: 800 }}>{fmtDistance(t.distanceM, settings.distanceUnit)}</div>
          </Link>
        ))}
      </div>
    </>
  );
}

function RunsList({ runs, allRuns, cars, onExport }: { cars: CrewCar[]; runs: PerformanceRun[]; /** Unfiltered, so a date filter can't hand out the PB badge. */ allRuns: PerformanceRun[]; onExport: (f: 'csv' | 'json') => void }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<string[]>([]);
  if (!runs.length) return <EmptyState icon={<IconFlag />} title="No performance runs" action={<Link className="btn btn-primary" to="/performance">Run a test</Link>}>Arm a test on a closed, legal track to record your first run.</EmptyState>;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 6 ? s : [...s, id]));
  return (
    <>
      <div className="row wrap">
        <button className="btn btn-sm" onClick={() => onExport('csv')}><IconDownload /> CSV</button>
        <button className="btn btn-sm" onClick={() => onExport('json')}><IconDownload /> JSON</button>
        <div className="grow" />
        <button className="btn btn-sm btn-primary" disabled={selected.length < 2} onClick={() => navigate(`/history/compare?ids=${selected.join(',')}`)}>Compare ({selected.length})</button>
      </div>
      <div className="tiny dim">Tick up to 6 runs to compare.</div>
      <div className="list">
        {runs.map((r) => {
          const pb = personalBest(ofCar(allRuns, cars, carIdOf(r, cars)), r.testId);
          return (
            <div key={r.id} className="list-item">
              <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} aria-label="Select for comparison" style={{ width: 20, height: 20, accentColor: 'var(--red)' }} />
              <Link to={`/history/run/${r.id}`} className="grow" style={{ textDecoration: 'none', color: 'inherit', minWidth: 0 }}>
                <div className="li-title">{r.testName} {pb?.id === r.id && <span className="pb-badge" style={{ marginLeft: 6 }}>PB</span>}</div>
                <div className="li-sub">{fmtDateTime(r.startedAt)} · {r.mode}</div>
                {r.car && <div className="li-sub">{carWithBuild(r.car)}</div>}
                <div style={{ marginTop: 4 }}><QualityChip grade={r.result.quality.grade} /></div>
              </Link>
              <div className="li-right num" style={{ fontWeight: 800, fontSize: 18 }}>{r.result.completed && r.result.elapsedS != null ? `${r.result.elapsedS.toFixed(2)}s` : '—'}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Analytics({ runs: allRuns, cars, testFilter, tests }: { cars: CrewCar[]; runs: PerformanceRun[]; testFilter: string; tests: import('../types').TestDefinition[] }) {
  const { settings } = useSettings();
  // A trend across different cars means nothing, so it follows the car of the latest run.
  const several = carIds(allRuns, cars).length > 1;
  const carId = allRuns.length ? carIdOf(allRuns[0], cars) : null;
  const runs = useMemo(() => ofCar(allRuns, cars, carId), [allRuns, cars, carId]);
  const testId = testFilter === 'all' ? (runs.find((r) => r.result.completed)?.testId ?? '0-100') : testFilter;
  const test = tests.find((t) => t.id === testId);
  const done = useMemo(() => runs.filter((r) => r.testId === testId && r.result.completed && r.result.elapsedS != null).sort((a, b) => a.startedAt - b.startedAt), [runs, testId]);
  if (!done.length) return <EmptyState icon={<IconHistory />} title="No completed runs to analyse">Complete a run (or change filters) to see personal bests, averages and trends.</EmptyState>;
  const times = done.map((r) => r.result.elapsedS!);
  const best = Math.min(...times);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const bestIdx = times.indexOf(best);
  const bestAccel = Math.max(...done.map((r) => r.result.avgAccelMs2 ?? 0));
  const traps = done.map((r) => r.result.trapSpeedKmh ?? 0);
  const last = times[times.length - 1];
  const prev = times.length > 1 ? times[times.length - 2] : null;
  return (
    <>
      {several && <div className="small muted">{carLabel(carId, allRuns, cars)} (choose another car in Filters)</div>}
      <div className="card-title" style={{ margin: 0 }}>{test?.name ?? testId} · {done.length} completed run(s){testFilter === 'all' && <span className="dim"> (choose a test type above)</span>}</div>
      <div className="tiles">
        <Tile label="Personal best" value={best.toFixed(2)} unit="s" sub={fmtDate(done[bestIdx].startedAt)} />
        <Tile label="Average" value={avg.toFixed(2)} unit="s" sub={`${(avg - best).toFixed(2)} s off PB`} />
        <Tile label="Best avg accel" value={(bestAccel / 9.80665).toFixed(2)} unit="g" />
        <Tile label={test?.kind === 'distance' ? 'Best trap' : 'Last vs previous'} value={test?.kind === 'distance' ? fmtSpeed(Math.max(...traps) / 3.6, settings.speedUnit, 1) : prev != null ? `${last - prev > 0 ? '+' : ''}${(last - prev).toFixed(2)}` : '--'} unit={test?.kind === 'distance' ? '' : 's'} />
      </div>
      <div className="card">
        <div className="card-title">Performance trend</div>
        <XYChart series={[{ label: 'Elapsed time', points: done.map((r, i) => ({ x: i + 1, y: r.result.elapsedS! })) }, { label: 'Personal best', points: done.map((_, i) => ({ x: i + 1, y: Math.min(...times.slice(0, i + 1)) })), dashed: true }]} xLabel="run #" yLabel="s" />
      </div>
      <div className="card">
        <div className="card-title">Runs by date</div>
        <BarChart labels={done.map((r) => fmtDate(r.startedAt))} values={times} yLabel="s" highlight={bestIdx} />
      </div>
    </>
  );
}
