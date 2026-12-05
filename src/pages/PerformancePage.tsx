import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { deleteTestDefinition, personalBest, saveRun, saveTestDefinition } from '../database/repo';
import { useGps, useSampleFresh } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useActiveVehicle } from '../hooks/misc';
import { Banner, Modal, QualityChip, Segmented, Tile, toast } from '../components/ui';
import { IconPlus, IconTrash, IconFlag, IconWarn } from '../components/Icons';
import { GPS_DISCLAIMER, SAFETY_TEXT, TRACK_TEXT } from '../components/SafetyNotice';
import { Speedometer } from '../components/Speedometer';
import { BUILT_IN_TESTS, FT, MILE, RunDetector, analyzeRun, manualSegmentSummary, type DetectorStatus, type PerfSample } from '../utils/performance';
import { alertEvent } from '../services/alerts';
import { novaLines, novaSay } from '../services/nova';
import { uid } from '../utils/id';
import { fmtSpeed } from '../utils/format';
import { vehicleTitle } from '../utils/vehicleSummary';
import type { GpsSample, PerformanceRun, RunMode, TestDefinition } from '../types';

const toPerf = (s: GpsSample): PerfSample & { lat: number; lon: number; rawSpeed: number | null; heading: number | null } => ({
  t: s.t, speed: s.speed, accuracy: s.accuracy, speedSource: s.speedSource, lat: s.lat, lon: s.lon, rawSpeed: s.rawSpeed, heading: s.heading,
});

export default function PerformancePage() {
  const gps = useGps();
  const fresh = useSampleFresh();
  const { settings } = useSettings();
  const { vehicle } = useActiveVehicle();
  const navigate = useNavigate();
  const customDefs = useLiveQuery(() => db.testDefinitions.toArray(), []) ?? [];
  const runs = useLiveQuery(() => db.runs.toArray(), []) ?? [];
  const tests = useMemo(() => [...BUILT_IN_TESTS, ...customDefs], [customDefs]);

  const [testId, setTestId] = useState('0-100');
  const [mode, setMode] = useState<RunMode>('auto');
  const [armed, setArmed] = useState(false);
  const [manualRunning, setManualRunning] = useState(false);
  const [status, setStatus] = useState<DetectorStatus | null>(null);
  const [lastRun, setLastRun] = useState<PerformanceRun | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [, tick] = useState(0);

  const test = tests.find((t) => t.id === testId) ?? BUILT_IN_TESTS[1];
  const detector = useRef<RunDetector | null>(null);
  const history = useRef<ReturnType<typeof toPerf>[]>([]);
  const manualBuf = useRef<ReturnType<typeof toPerf>[]>([]);
  const prevState = useRef<string>('');
  const analyzeOpts = { launchThresholdKmh: settings.launchThresholdKmh, maxInterpolationGapS: settings.maxInterpolationGapS };
  const alertOpts = { sound: settings.soundAlerts, vibration: settings.vibrationAlerts };

  // Rolling 3-minute history of validated samples (used to store the run's raw data).
  useEffect(() => gps.subscribe((s) => {
    const p = toPerf(s);
    history.current.push(p);
    const cutoff = p.t - 180_000;
    while (history.current.length && history.current[0].t < cutoff) history.current.shift();
    if (manualRunning) manualBuf.current.push(p);
    const det = detector.current;
    if (armed && det) {
      const st = det.push(p);
      if (st.state !== prevState.current) {
        if (st.state === 'ready') { alertEvent('armed', alertOpts); if (settings.novaPerfCallouts) novaSay(novaLines.armed(test.name.replace('–', ' to ')), 'alert'); }
        if (st.state === 'running') { alertEvent('start', alertOpts); if (settings.novaPerfCallouts) novaSay(novaLines.go(), 'alert'); setRunningSince(Date.now()); }
        if (st.state === 'waiting' && prevState.current === 'running') { alertEvent('abort', alertOpts); if (settings.novaPerfCallouts) novaSay(novaLines.aborted(), 'alert'); }
        if (st.state !== 'running') setRunningSince(null);
        prevState.current = st.state;
      }
      setStatus({ ...st });
      if (st.state === 'completed' && st.result) {
        alertEvent('finish', alertOpts);
        void persist(st.result, 'auto');
        setArmed(false);
      }
    }
  }), [gps.subscribe, armed, manualRunning, settings.soundAlerts, settings.vibrationAlerts]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!runningSince && !manualRunning) return;
    const id = window.setInterval(() => tick((n) => n + 1), 50);
    return () => window.clearInterval(id);
  }, [runningSince, manualRunning]);

  async function persist(result: PerformanceRun['result'], runMode: RunMode, samplesOverride?: ReturnType<typeof toPerf>[]) {
    const run: PerformanceRun = {
      id: uid('run_'), vehicleId: vehicle?.id ?? null, testId: test.id, testName: test.name, definition: test, mode: runMode,
      startedAt: result.startT ?? Date.now(), result, notes: '',
    };
    const from = (result.startT ?? 0) - 3000;
    const to = (result.endT ?? Date.now()) + 1500;
    const src = samplesOverride ?? history.current.filter((s) => s.t >= from && s.t <= to);
    await saveRun(run, src.map((s) => ({ t: s.t, lat: s.lat, lon: s.lon, accuracy: s.accuracy, rawSpeed: s.rawSpeed, speed: s.speed, speedSource: s.speedSource ?? 'gps', heading: s.heading })));
    setLastRun(run);
    if (settings.novaPerfCallouts && result.completed && result.elapsedS != null) {
      const prevPb = personalBest(runs, run.vehicleId, run.testId);
      const isPb = !prevPb || (prevPb.result.elapsedS ?? Infinity) > result.elapsedS;
      novaSay(novaLines.result(test.name.replace('–', ' to '), result.elapsedS.toFixed(2), isPb && result.quality.grade !== 'invalid'), 'alert');
    }
    toast(result.completed ? `${test.name}: ${result.elapsedS?.toFixed(2)} s saved` : 'Run saved (incomplete)');
  }

  const arm = () => {
    gps.start();
    detector.current = new RunDetector(test, analyzeOpts);
    prevState.current = '';
    setStatus(detector.current.status);
    setLastRun(null);
    setArmed(true);
  };
  const disarm = () => { setArmed(false); setStatus(null); setRunningSince(null); detector.current = null; };

  const manualStart = () => {
    gps.start();
    manualBuf.current = [];
    const last = history.current[history.current.length - 1];
    if (last) manualBuf.current.push(last); // include the most recent sample as the pre-roll point
    setLastRun(null);
    setRunningSince(Date.now());
    setManualRunning(true);
    alertEvent('start', alertOpts);
  };
  const manualStop = async () => {
    setManualRunning(false);
    setRunningSince(null);
    alertEvent('finish', alertOpts);
    const buf = manualBuf.current.slice();
    let r = analyzeRun(buf, test, analyzeOpts);
    if (!r.completed) r = manualSegmentSummary(buf, analyzeOpts);
    await persist(r, 'manual', buf);
  };

  const pbFor = (t: TestDefinition) => personalBest(runs, vehicle?.id ?? null, t.id);
  const liveElapsed = runningSince ? (Date.now() - runningSince) / 1000 : status?.elapsedS ?? 0;
  const stateLabel = manualRunning ? 'running' : status?.state ?? 'idle';
  const gpsOk = gps.status === 'active';
  const pb = pbFor(test);

  return (
    <div className="page">
      <div>
        <h1 className="page-title">Performance tests</h1>
        <div className="page-sub">{vehicle ? <>Recording to <b>{vehicleTitle(vehicle)}</b> · <Link to="/garage">change</Link></> : <>No vehicle selected — <Link to="/garage">select one</Link> to keep separate histories.</>}</div>
      </div>

      <Link to="/track" className="list-item" style={{ borderColor: 'var(--red)' }}>
        <IconFlag width={22} height={22} className="red" />
        <div className="grow"><div className="li-title">TRACK MODE</div><div className="li-sub">Lap timer, best lap & delta, G-meter, Nova lap call-outs</div></div>
        <span className="chip red">OPEN</span>
      </Link>

      <div className="banner danger"><IconWarn /><div><strong>{TRACK_TEXT}</strong> {SAFETY_TEXT}</div></div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}>Select test</div>
          <button className="btn btn-sm btn-ghost" onClick={() => setShowCustom(true)}><IconPlus /> Custom</button>
        </div>
        <div className="test-grid">
          {tests.map((t) => {
            const p = pbFor(t);
            return (
              <button key={t.id} className={`test-btn ${t.id === testId ? 'on' : ''}`} onClick={() => { if (!armed && !manualRunning) setTestId(t.id); }} disabled={armed || manualRunning}>
                <div className="row-between"><span className="n">{t.name}</span>{!t.builtIn && <span className="chip dim" style={{ padding: '1px 6px' }}>custom</span>}</div>
                <div className="pb">{p ? <>PB <b className="num" style={{ color: 'var(--white)' }}>{p.result.elapsedS!.toFixed(2)} s</b></> : 'No PB yet'}</div>
              </button>
            );
          })}
        </div>
        {!test.builtIn && !armed && (
          <button className="btn btn-sm btn-danger" style={{ marginTop: 10 }} onClick={async () => { await deleteTestDefinition(test.id); setTestId('0-100'); }}><IconTrash /> Delete custom test</button>
        )}
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="card-title" style={{ margin: 0 }}>{test.name}</div>
          <div style={{ width: 200 }}>
            <Segmented<RunMode> ariaLabel="Timing mode" value={mode} onChange={(m) => { if (!armed && !manualRunning) setMode(m); }}
              options={[{ value: 'auto', label: 'AUTO' }, { value: 'manual', label: 'MANUAL' }]} />
          </div>
        </div>

        {!gpsOk && <Banner kind="warn">{gps.status === 'denied' ? 'Location permission denied — enable it in browser settings.' : gps.status === 'idle' ? 'GPS is off. Arming a test will request location access.' : 'Waiting for a GPS fix…'}</Banner>}

        <div className={`run-state ${stateLabel}`} style={{ marginTop: 12 }}>
          {manualRunning ? 'Manual timing' : status ? status.message : mode === 'auto' ? 'Not armed' : 'Ready for manual timing'}
        </div>
        <div className="run-timer num" style={{ margin: '8px 0' }}>{(stateLabel === 'completed' && status?.result ? status.result.elapsedS ?? 0 : liveElapsed).toFixed(2)}<span className="muted" style={{ fontSize: 22 }}> s</span></div>
        <div style={{ maxWidth: 240, margin: '0 auto' }}>
          <Speedometer speedMs={fresh && gps.sample ? gps.sample.speed : null} peakMs={0} unit={settings.speedUnit} compact showPeak={false} label={`${settings.speedUnit === 'mph' ? 'mph' : 'km/h'} · raw GPS`} />
        </div>

        <div className="row" style={{ marginTop: 12 }}>
          {mode === 'auto' && !armed && <button className="btn btn-primary btn-lg grow" onClick={arm} disabled={gps.status === 'denied' || gps.status === 'unsupported'}><IconFlag /> ARM AUTO-DETECT</button>}
          {mode === 'auto' && armed && <button className="btn btn-lg grow" onClick={disarm}>CANCEL</button>}
          {mode === 'manual' && !manualRunning && <button className="btn btn-primary btn-lg grow" onClick={manualStart} disabled={!gpsOk}>START</button>}
          {mode === 'manual' && manualRunning && <button className="btn btn-primary btn-lg grow" onClick={manualStop}>STOP</button>}
        </div>
        <div className="tiny dim" style={{ marginTop: 10, lineHeight: 1.5 }}>
          {mode === 'auto'
            ? (test.kind === 'distance' || (test.fromKmh ?? 0) === 0)
              ? `Auto: come to a complete stop; timing starts when speed rises above ${settings.launchThresholdKmh} km/h and stops at the target. Rollout is not applied.`
              : `Auto: drive below ${test.fromKmh} km/h; timing starts as you accelerate through ${test.fromKmh} and stops at ${test.toKmh} km/h.`
            : 'Manual: tap START and STOP. The selected test is detected inside the window using recorded GPS samples; if it is not completed, the window is saved as an incomplete run.'}
        </div>
      </div>

      {lastRun && <LastResult run={lastRun} onOpen={() => navigate(`/history/run/${lastRun.id}`)} isPb={pb?.id === lastRun.id} />}

      <Banner kind="info">{GPS_DISCLAIMER} Typical phone GPS updates about once per second; some devices are faster. Runs with gaps, poor accuracy or position-derived speed are flagged.</Banner>

      {showCustom && <CustomTestModal onClose={() => setShowCustom(false)} onSaved={(id) => { setTestId(id); setShowCustom(false); }} />}
    </div>
  );
}

function LastResult({ run, onOpen, isPb }: { run: PerformanceRun; onOpen: () => void; isPb: boolean }) {
  const { settings } = useSettings();
  const r = run.result;
  return (
    <div className="card red-edge">
      <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Last result</div><div className="row">{isPb && <span className="pb-badge">PB</span>}<QualityChip grade={r.quality.grade} /></div></div>
      {r.completed ? (
        <div className="tiles three" style={{ marginTop: 10 }}>
          <Tile label="Time" value={r.elapsedS!.toFixed(2)} unit="s" sub={r.startEstimated || r.endEstimated ? 'includes estimated crossing' : 'sample-based'} />
          <Tile label={run.definition.kind === 'distance' ? 'Trap' : 'Distance'} value={run.definition.kind === 'distance' ? fmtSpeed((r.trapSpeedKmh ?? 0) / 3.6, settings.speedUnit, 1) : `${r.distanceM?.toFixed(0)} m`} />
          <Tile label="Avg accel" value={r.avgAccelMs2 != null ? (r.avgAccelMs2 / 9.80665).toFixed(2) : '--'} unit="g" />
        </div>
      ) : <p className="small muted" style={{ marginTop: 8 }}>{r.failureReason}</p>}
      {r.quality.issues.length > 0 && <ul className="tiny dim" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{r.quality.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      <button className="btn btn-block" style={{ marginTop: 10 }} onClick={onOpen}>View details, charts & share card</button>
    </div>
  );
}

function CustomTestModal({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [kind, setKind] = useState<'speed' | 'distance'>('speed');
  const [from, setFrom] = useState('0');
  const [to, setTo] = useState('80');
  const [dist, setDist] = useState('100');
  const [dUnit, setDUnit] = useState<'m' | 'ft' | 'mi'>('m');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    let def: TestDefinition;
    if (kind === 'speed') {
      const f = Number(from), t = Number(to);
      if (!Number.isFinite(f) || !Number.isFinite(t) || f < 0 || t <= f || t > 400) { setErr('Enter a valid range (end speed above start, max 400 km/h).'); return; }
      def = { id: uid('test_'), name: `${f}–${t} km/h`, kind: 'speed', fromKmh: f, toKmh: t, builtIn: false };
    } else {
      const d = Number(dist);
      if (!Number.isFinite(d) || d <= 0) { setErr('Enter a valid distance.'); return; }
      const m = dUnit === 'ft' ? d * FT : dUnit === 'mi' ? d * MILE : d;
      if (m > 5000) { setErr('Maximum distance is 5 km.'); return; }
      def = { id: uid('test_'), name: `${d} ${dUnit}`, kind: 'distance', distanceM: m, builtIn: false };
    }
    await saveTestDefinition(def);
    onSaved(def.id);
  };
  return (
    <Modal title="Custom test" onClose={onClose}>
      <div className="col" style={{ gap: 12 }}>
        <Segmented ariaLabel="Test type" value={kind} onChange={setKind} options={[{ value: 'speed', label: 'Speed interval' }, { value: 'distance', label: 'Distance' }]} />
        {kind === 'speed' ? (
          <div className="form-grid">
            <div className="field"><label>From (km/h)</label><input className="input" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label>To (km/h)</label><input className="input" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
        ) : (
          <div className="form-grid">
            <div className="field"><label>Distance (from standstill)</label><input className="input" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} /></div>
            <div className="field"><label>Unit</label><select className="select" value={dUnit} onChange={(e) => setDUnit(e.target.value as 'm' | 'ft' | 'mi')}><option value="m">metres</option><option value="ft">feet</option><option value="mi">miles</option></select></div>
          </div>
        )}
        {err && <Banner kind="warn">{err}</Banner>}
        <button className="btn btn-primary btn-block" onClick={save}>Save test</button>
      </div>
    </Modal>
  );
}
