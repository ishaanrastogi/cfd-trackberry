import { safeSession } from '../utils/safeStorage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../database/db';
import { getTrackSummaries } from '../database/repo';
import { uid } from '../utils/id';
import { LapMap } from '../components/LapMap';
import { BestList, lapRows } from '../components/DriveReport';
import { lapLength } from '../utils/driveReport';
import { findTrack, fmtTrackLength, groupTracks, summarizeSession, trackLabel, type SessionSummary } from '../utils/trackRecords';
import { GatePicker } from '../components/GatePicker';
import { FusionBadge } from '../components/FusionBadge';
import { useFusion } from '../hooks/fusion';
import type { RunImu, TrackLayout, TrackPoint, TrackSession } from '../types';
import { useGps, useSampleFresh } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { Speedometer } from '../components/Speedometer';
import { GMeter } from '../components/GMeter';
import { Banner, Modal, toast } from '../components/ui';
import { IconCar, IconFlag, IconWarn } from '../components/Icons';
import { CarPicker } from '../components/CarPicker';
import { useCars } from '../hooks/cars';
import { carIdOf, carWithBuild, tracksOfCar } from '../utils/cars';
import type { CrewCar } from '../utils/crew';
import { TRACK_TEXT } from '../components/SafetyNotice';
import { LapTimer, fmtLapTime, type Lap } from '../utils/laps';
import { novaLines, novaSay } from '../services/nova';
import { alertEvent } from '../services/alerts';
import { requestWakeLock, releaseWakeLock } from '../services/wakeLock';
import { downloadText, toCsv } from '../utils/csv';
import { speedFromMs, speedLabel } from '../utils/units';

const fmtLap = fmtLapTime;
const MAX_POINTS = 30000; // ~8 h at 1 Hz
const IMU_STEP_MS = 50; // keep motion data at ~20 Hz
const MAX_IMU = 20 * 3600 * 3; // ~3 h

/** Motion samples collected for the current session (phone frame, gravity removed). */
interface ImuBuf { t: number[]; hx: number[]; hy: number[]; hz: number[]; lastT: number; forward: [number, number, number] | null; up: [number, number, number] | null }
const r3 = (x: number) => Math.round(x * 1000) / 1000;
function packTrackImu(b: ImuBuf | undefined): RunImu | undefined {
  if (!b || b.t.length < 10) return undefined;
  const t0 = b.t[0];
  const v3 = (v: [number, number, number] | null) => (v ? [r3(v[0]), r3(v[1]), r3(v[2])] as [number, number, number] : null);
  return { t0, t: b.t.map((t) => Math.round(t - t0)), hx: b.hx.slice(), hy: b.hy.slice(), hz: b.hz.slice(), forward: v3(b.forward), up: v3(b.up) };
}

/**
 * Track mode: glanceable full-screen layout for closed-circuit use.
 * Large speed, lap timer with a GPS start/finish gate, last/best lap with delta, G-meter.
 */
export default function TrackPage() {
  const gps = useGps();
  const fresh = useSampleFresh();
  const { settings, update } = useSettings();
  const [picker, setPicker] = useState(false);
  const fz = useFusion();
  const timer = useRef<LapTimer | null>(null);
  const [laps, setLaps] = useState<Lap[]>([]);
  const [lapStart, setLapStart] = useState<number | null>(null);
  const [lastDelta, setLastDelta] = useState<number | null>(null);
  const [peak, setPeak] = useState(0);
  const [ack, setAckState] = useState(() => safeSession.getItem('dragy.trackAck') === '1');
  const setAck = (v: boolean) => { if (v) safeSession.setItem('dragy.trackAck', '1'); setAckState(v); };
  const [, tick] = useState(0);
  const lapStartWall = useRef<number | null>(null);
  // Current session: GPS line + laps, saved to History after every lap and when leaving.
  const session = useRef<{ id: string; startedAt: number; points: TrackPoint[]; imu?: ImuBuf; car?: CrewCar } | null>(null);
  const { cars, car, ask, choose } = useCars();
  const carsRef = useRef(cars);
  carsRef.current = cars;
  const [asking, setAsking] = useState(false);
  /** The car of this session. Undefined until it is picked. */
  const [sessionCar, setSessionCar] = useState<CrewCar | undefined>();
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  // Best laps: earlier sessions are read when a session starts; the current one is added after every lap.
  const [past, setPast] = useState<SessionSummary[]>([]);
  const [saved, setSaved] = useState<TrackSession | null>(null);
  const pastRef = useRef<SessionSummary[]>([]);
  const loadPast = useCallback(async () => {
    try { const all = await getTrackSummaries(); pastRef.current = all; setPast(all); } catch { /* no records shown */ }
  }, []);

  const saveSession = useCallback(async () => {
    const lt = timer.current, ss = session.current;
    if (!lt || !ss || lt.laps.length === 0) return null;
    const best = lt.best;
    const rec: TrackSession = {
      id: ss.id, name: `Track session ${new Date(ss.startedAt).toLocaleString()}`, startedAt: ss.startedAt,
      endedAt: lt.laps[lt.laps.length - 1].endT, gate: { ...lt.gate }, finish: lt.finish ? { ...lt.finish } : null, laps: lt.laps.map((l) => ({ ...l })),
      points: ss.points.slice(), bestLapS: best ? best.timeS : null,
    };
    if (ss.car) rec.car = { ...ss.car };
    const imu = packTrackImu(ss.imu);
    if (imu) rec.imu = imu;
    const known = findTrack(groupTracks(pastRef.current.filter((x) => x.id !== rec.id)), { gate: rec.gate, finish: rec.finish ?? null }, lapLength(rec.points, rec.laps[0]));
    if (known?.name) rec.trackName = known.name;
    setSaved(rec);
    try { await db.trackSessions.put(rec); setSavedId(rec.id); return rec.id; } catch { return null; }
  }, []);
  // Save when leaving the Track tab.
  useEffect(() => () => { void saveSession(); }, [saveSession]);

  useEffect(() => { gps.start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void requestWakeLock();
    return () => { void releaseWakeLock(); };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 33);
    return () => window.clearInterval(id);
  }, []);

  // Keep the motion-sensor stream for the whole session (the fusion engine only holds ~3 minutes),
  // so the export can include motion-sensors.csv and sensor G-force charts.
  useEffect(() => {
    if (!fz.enabled) return;
    const id = window.setInterval(() => {
      const ss = session.current;
      if (!ss) return;
      const b = ss.imu ??= { t: [], hx: [], hy: [], hz: [], lastT: ss.startedAt - 1, forward: null, up: null };
      for (const p of fz.engine.log.range(b.lastT + 0.001, Infinity)) {
        b.lastT = p.t;
        if (b.t.length >= MAX_IMU || (b.t.length && p.t - b.t[b.t.length - 1] < IMU_STEP_MS)) continue;
        b.t.push(p.t); b.hx.push(r3(p.h[0])); b.hy.push(r3(p.h[1])); b.hz.push(r3(p.h[2]));
      }
      b.forward = fz.engine.forward ?? b.forward;
      b.up = fz.engine.up ?? b.up;
    }, 1000);
    return () => window.clearInterval(id);
  }, [fz.enabled, fz.engine]);

  useEffect(() => gps.subscribe((s) => {
    setPeak((p) => Math.max(p, s.speed));
    const lt = timer.current;
    if (!lt) return;
    const ss = session.current;
    if (ss && ss.points.length < MAX_POINTS) ss.points.push({ t: s.t, lat: s.lat, lon: s.lon, speed: s.speed, accuracy: s.accuracy, altitude: s.altitude });
    const ev = lt.push(s);
    if (!ev) return;
    if (ev.type === 'start') {
      lapStartWall.current = Date.now() - (s.t - ev.t);
      setLapStart(ev.t);
      alertEvent('start', { sound: settings.soundAlerts, vibration: settings.vibrationAlerts });
      novaSay('Lap one. Clock is running.', 'alert');
    } else {
      lapStartWall.current = Date.now() - (s.t - ev.lap.endT);
      setLapStart(ev.lap.endT);
      setLaps([...lt.laps]);
      setLastDelta(ev.deltaS);
      if (session.current) setPoints(session.current.points.slice());
      // A record only when it beats every earlier lap here, including laps from other days.
      const len = session.current ? lapLength(session.current.points, ev.lap) : null;
      const mine = carIdOf(session.current ?? {}, carsRef.current);
      const before = findTrack(tracksOfCar(groupTracks(pastRef.current.filter((x) => x.id !== session.current?.id)), carsRef.current, mine), { gate: lt.gate, finish: lt.finish }, len);
      const newPb = !!before && ev.best && ev.lap.timeS < before.laps[0].timeS;
      if (newPb) toast(`New personal best: ${fmtLap(ev.lap.timeS)}`);
      void saveSession();
      alertEvent('finish', { sound: settings.soundAlerts, vibration: settings.vibrationAlerts });
      const delta = ev.deltaS == null ? null : `${ev.deltaS > 0 ? 'plus' : 'minus'} ${Math.abs(ev.deltaS).toFixed(2)}`;
      novaSay(novaLines.lap(ev.lap.n, fmtLap(ev.lap.timeS).replace(':', ' minutes '), delta, ev.best, newPb), 'alert');
    }
  }), [gps.subscribe, settings.soundAlerts, settings.vibrationAlerts]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetRun = () => {
    setSavedId(null); setPoints([]); setSaved(null);
    void loadPast();
    setLaps([]); setLapStart(null); setLastDelta(null); lapStartWall.current = null;
  };

  const armLayout = (layout: TrackLayout, firstPoint?: TrackPoint) => {
    timer.current = new LapTimer(layout.start, 15, layout.finish);
    // Sensor fusion: place line crossings using the speed profile between GPS fixes.
    timer.current.timeRefiner = (t0, t1, f) => fz.engine.crossingTime(t0, t1, f);
    // With more than one car the timer still arms straight away, so no lap is lost while the driver picks.
    const only = ask ? undefined : car ?? undefined;
    session.current = { id: uid('trk_'), startedAt: Date.now(), points: firstPoint ? [firstPoint] : [], car: only };
    setSessionCar(only);
    setAsking(ask);
    resetRun();
  };

  const pickCar = (c: CrewCar) => {
    choose(c);
    if (session.current) session.current.car = c;
    setSessionCar(c); setAsking(false);
    void saveSession(); // laps already driven get the car too
  };

  // Lines drawn earlier are remembered: arm the timer with them when the tab opens.
  useEffect(() => {
    if (!timer.current && settings.trackLayout) armLayout(settings.trackLayout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveLayout = async (layout: TrackLayout) => {
    setPicker(false);
    if (fz.enabled && fz.access === 'needs-permission') void fz.requestPermission(); // iPhone: needs a tap
    await saveSession();
    update({ trackLayout: layout });
    armLayout(layout);
    novaSay(novaLines.trackStart(), 'alert');
    toast(layout.finish ? 'Start and finish lines saved' : 'Start/finish line saved');
  };

  const clearLayout = async () => {
    await saveSession();
    update({ trackLayout: null });
    timer.current = null; session.current = null;
    setSessionCar(undefined); setAsking(false);
    resetRun();
    toast('Lines cleared');
  };

  const endSession = async () => {
    const id = await saveSession();
    // Keep the saved lines armed for the next session.
    if (settings.trackLayout) armLayout(settings.trackLayout);
    else { timer.current = null; session.current = null; setSessionCar(undefined); setAsking(false); resetRun(); }
    toast(id ? 'Session saved to History' : 'Session ended (no laps to save)');
  };

  const setGate = async () => {
    const s = gps.sample;
    if (!s) { toast('Waiting for a GPS fix'); return; }
    const heading = s.heading ?? gps.markerHeading;
    if (heading == null) { toast('Drive slowly across the line so the direction is known, then set it'); return; }
    await saveSession(); // keep the previous session's laps if the line is moved
    const layout: TrackLayout = { start: { lat: s.lat, lon: s.lon, heading, widthM: 30 }, finish: null, savedAt: Date.now() };
    update({ trackLayout: layout });
    armLayout(layout, { t: s.t, lat: s.lat, lon: s.lon, speed: s.speed, accuracy: s.accuracy, altitude: s.altitude });
    novaSay(novaLines.trackStart(), 'alert');
    toast('Start/finish line set here');
  };

  const best = laps.reduce<Lap | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  const last = laps[laps.length - 1] ?? null;
  const current = lapStartWall.current ? (Date.now() - lapStartWall.current) / 1000 : null;
  const u = settings.speedUnit;
  const carId = carIdOf({ car: sessionCar }, cars);
  const tracks = useMemo(() => tracksOfCar(groupTracks([...past.filter((x) => x.id !== saved?.id), ...(saved ? [summarizeSession(saved)] : [])]), cars, carId), [past, saved, cars, carId]);
  const lastLen = useMemo(() => (saved ? lapLength(saved.points, saved.laps[saved.laps.length - 1]) : null), [saved]);
  const lines = timer.current ? { gate: timer.current.gate, finish: timer.current.finish } : null;
  const track = lines ? findTrack(tracks, lines, lastLen) : null;

  return (
    <div className="track">
      <div className="track-top">
        <h1 className="page-title grow">Track</h1>
        <FusionBadge />
        <span className="status-pill"><span className={`dot ${fresh ? 'green' : 'red'} ${fresh ? '' : 'pulse'}`} />{fresh && gps.sample ? `±${Math.round(gps.sample.accuracy)} m` : 'No GPS'}</span>
      </div>

      <div className="track-grid">
        <section className="track-speed">
          <Speedometer speedMs={fresh && gps.sample ? (fz.state === 'fused' ? fz.engine.speedAt(Date.now()) ?? gps.sample.filteredSpeed : gps.sample.filteredSpeed) : null} peakMs={peak} unit={u} stale={!fresh} />
        </section>

        <section className="track-laps">
          <div className="track-current num">{fmtLap(current)}</div>
          <div className="row" style={{ justifyContent: 'center', gap: 12 }}>
            <div className="center"><div className="tile-label">PB</div><div className="num track-sm">{track ? fmtLap(track.laps[0].timeS) : '--'}</div></div>
            <div className="center"><div className="tile-label">Last</div><div className="num track-sm">{fmtLap(last?.timeS ?? null)}</div></div>
            <div className="center"><div className="tile-label">Best</div><div className="num track-sm">{fmtLap(best?.timeS ?? null)}</div></div>
            <div className="center"><div className="tile-label">Delta</div><div className={`num track-sm ${lastDelta == null ? '' : lastDelta <= 0 ? 'quality-good' : 'quality-poor'}`}>{lastDelta == null ? '--' : `${lastDelta > 0 ? '+' : ''}${lastDelta.toFixed(2)}`}</div></div>
          </div>
          {ask && timer.current && <button className={`btn btn-block ${sessionCar ? 'btn-ghost' : ''}`} onClick={() => setAsking(true)}><IconCar /> {sessionCar ? carWithBuild(sessionCar) : 'CHOOSE YOUR CAR'}</button>}
          <button className="btn btn-primary btn-lg btn-block" onClick={() => setPicker(true)}><IconFlag /> {timer.current ? 'EDIT LINES ON MAP' : 'MARK LINES ON MAP'}</button>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-sm grow" onClick={setGate}>{timer.current ? 'Reset line here' : 'Set line where I am'}</button>
            {settings.trackLayout && <button className="btn btn-sm btn-ghost" onClick={clearLayout}>Clear lines</button>}
          </div>
          <div className="tiny dim center">{!timer.current
            ? 'Tap both edges of the track on the map to draw the line. Or stop on the line and use your GPS position.'
            : timer.current.finish
              ? (lapStart ? 'Run in progress, cross the finish line' : `Sprint: cross the start line to begin${laps.length ? ` run ${laps.length + 1}` : ''}`)
              : (lapStart ? `Lap ${laps.length + 1} in progress` : 'Line set, cross it to start lap 1')}</div>
          {laps.length > 0 && (
            <div className="list" style={{ maxHeight: 160, overflow: 'auto' }}>
              {[...laps].reverse().map((l) => (
                <div key={l.n} className="row-between small" style={{ padding: '4px 2px', borderBottom: '1px solid var(--line)' }}>
                  <span className="muted">Lap {l.n}</span>
                  <span className="num" style={{ fontWeight: best?.n === l.n ? 900 : 600 }}>{fmtLap(l.timeS)}{l.estimated ? ' est.' : ''}</span>
                </div>
              ))}
              <button className="btn btn-sm" onClick={endSession}>End session &amp; save</button>
              <button className="btn btn-sm btn-ghost" onClick={() => downloadText(toCsv(laps.map((l) => ({ lap: l.n, time_s: l.timeS.toFixed(3), start: new Date(l.startT).toISOString(), end: new Date(l.endT).toISOString(), estimated: l.estimated }))), `trackberry-laps-${Date.now()}.csv`, 'text/csv')}>Export laps CSV</button>
            </div>
          )}
        </section>

        <section className="track-g">
          <div className="card-title" style={{ alignSelf: 'flex-start' }}>G-force</div>
          <GMeter size={260} />
          <div className="tiny dim center" style={{ marginTop: 4 }}>Peak {Math.round(speedFromMs(peak, u))} {speedLabel(u)}</div>
        </section>
      </div>

      {laps.length > 0 && timer.current && (
        <section className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div className="card-title" style={{ margin: 0 }}>Lap map</div>
            {savedId && <Link className="tiny" to={`/history/track/${savedId}`}>Saved in History</Link>}
          </div>
          <LapMap key={laps.length} gate={timer.current.gate} finish={timer.current.finish} laps={laps} points={points} unit={u} session={saved} tracks={tracks} />
        </section>
      )}

      {track && (
        <section className="card">
          <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Best {track.finish ? 'runs' : 'laps'} here</div><span className="small muted">{trackLabel(track)}{track.lenM != null && ` · ${fmtTrackLength(track.lenM)}`}</span></div>
          <BestList rows={lapRows(track.laps, !!track.finish, saved?.id)} />
        </section>
      )}

      <p className="tiny dim center"><IconWarn width={12} height={12} style={{ verticalAlign: '-2px' }} /> {TRACK_TEXT} Lap times come from phone GPS and are approximate.</p>

      {picker && (
        <GatePicker
          initial={settings.trackLayout}
          here={gps.sample ? { lat: gps.sample.lat, lon: gps.sample.lon } : null}
          onSave={saveLayout}
          onClose={() => setPicker(false)}
        />
      )}

      {ack && asking && !picker && <CarPicker cars={cars} onPick={pickCar} onClose={() => setAsking(false)} note={sessionCar ? undefined : 'Laps are timed either way. Without a car they can’t count towards a personal best or be shared until you choose one.'} />}

      {!ack && (
        <Modal title="Track mode" onClose={() => setAck(true)}>
          <Banner kind="danger"><strong>{TRACK_TEXT}</strong> Mount the phone securely before you drive. Nova will call out laps so you can keep your eyes on the track.</Banner>
          <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => setAck(true)}>I'm on a closed track</button>
        </Modal>
      )}
    </div>
  );
}
