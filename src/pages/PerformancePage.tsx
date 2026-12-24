import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { bestRuns, deleteTestDefinition, personalBest, saveRun, saveTestDefinition } from '../database/repo';
import { useGps, useSampleFresh } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { BestList, RunReport, runRows } from '../components/DriveReport';
import { Banner, Modal, QualityChip, Segmented, Tile, toast } from '../components/ui';
import { IconPlus, IconTrash, IconFlag } from '../components/Icons';
import { GPS_DISCLAIMER, TRACK_TEXT } from '../components/SafetyNotice';
import { Speedometer } from '../components/Speedometer';
import { BUILT_IN_TESTS, FT, MILE, RunDetector, analyzeRun, manualSegmentSummary, type DetectorStatus, type PerfSample } from '../utils/performance';
import { alertEvent } from '../services/alerts';
import { novaLines, novaSay } from '../services/nova';
import { uid } from '../utils/id';
import { useFusion } from '../hooks/fusion';
import { FusionBadge } from '../components/FusionBadge';
import { refineRunWithSensors } from '../utils/fusionRun';
import { packImu, retimeRun, timingNote } from '../utils/fusedRun';
import { ADVANCED_TIMING, NOVA_VOICE, SHOW_RECALIBRATE } from '../services/config';
import { novaBus } from '../services/novaBus';
import { RecalibrateButton } from '../components/RecalibrateButton';
import type { V3 } from '../utils/fusion';
import { fmtSpeed } from '../utils/format';
import { CarPicker } from '../components/CarPicker';
import { useCars } from '../hooks/cars';
import { carWithBuild, ofCar } from '../utils/cars';
import type { CrewCar } from '../utils/crew';
import type { GpsSample, PerformanceRun, RunMode, TestDefinition } from '../types';

const toPerf = (s: GpsSample): PerfSample & { lat: number; lon: number; altitude: number | null; rawSpeed: number | null; heading: number | null } => ({
  t: s.t, speed: s.speed, accuracy: s.accuracy, speedSource: s.speedSource, lat: s.lat, lon: s.lon, altitude: s.altitude, rawSpeed: s.rawSpeed, heading: s.heading,
});

export default function PerformancePage() {
  const gps = useGps();
  const fresh = useSampleFresh();
  const { settings } = useSettings();
  const navigate = useNavigate();
  const fz = useFusion();
  const customDefs = useLiveQuery(() => db.testDefinitions.toArray(), []) ?? [];
  const allRuns = useLiveQuery(() => db.runs.toArray(), []);
  const { cars, car, ask, choose } = useCars();
  // Personal bests are kept per car.
  const runs = useMemo(() => ofCar(allRuns ?? [], cars, car?.id ?? null), [allRuns, cars, car?.id]);
  /** The car of the run being timed, fixed when it was armed. */
  const runCar = useRef<CrewCar | null>(null);
  /** What to start once the car has been picked. */
  const [asking, setAsking] = useState<((c: CrewCar) => void) | null>(null);
  const withCar = (start: (c: CrewCar | null) => void) => {
    if (!ask) { start(car); return; }
    setAsking(() => (c: CrewCar) => { setAsking(null); choose(c); start(c); });
  };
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
  // Advanced timing: never snap a crossing to the next GPS point just because fixes came slightly over 1 s apart.
  const analyzeOpts = { launchThresholdKmh: settings.launchThresholdKmh, maxInterpolationGapS: ADVANCED_TIMING ? Math.max(settings.maxInterpolationGapS, 2.5) : settings.maxInterpolationGapS };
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
      let runForward: V3 | null = null;
      if (st.state === 'completed' && st.result && ADVANCED_TIMING && st.result.startT != null) {
        // Advanced timing: exact crossings between GPS points, motion sensors through the whole run.
        const imu = fz.enabled ? fz.engine.log.range(st.result.startT - 4000, p.t + 500) : [];
        const rt = retimeRun(st.result, det.samples, test, settings.launchThresholdKmh, imu, fz.engine.forward);
        st.result = rt.result;
        runForward = rt.forward;
        st.elapsedS = st.result.elapsedS ?? st.elapsedS;
      } else if (st.state === 'completed' && st.result && fz.enabled && st.result.startT != null) {
        // Sensor fusion: sharpen launch onset and the finish between GPS fixes.
        const imu = fz.engine.log.range(st.result.startT - 4000, p.t + 500);
        st.result = refineRunWithSensors(st.result, det.samples, test, settings.launchThresholdKmh, imu, fz.engine.forward);
        st.elapsedS = st.result.elapsedS ?? st.elapsedS;
      }
      setStatus({ ...st });
      if (st.state === 'completed' && st.result) {
        alertEvent('finish', alertOpts);
        void persist(st.result, 'auto', undefined, runForward);
        setArmed(false);
      }
    }
  }), [gps.subscribe, armed, manualRunning, settings.soundAlerts, settings.vibrationAlerts]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!runningSince && !manualRunning) return;
    const id = window.setInterval(() => tick((n) => n + 1), 50);
    return () => window.clearInterval(id);
  }, [runningSince, manualRunning]);

  async function persist(result: PerformanceRun['result'], runMode: RunMode, samplesOverride?: ReturnType<typeof toPerf>[], forward?: V3 | null) {
    const run: PerformanceRun = {
      id: uid('run_'), vehicleId: null, testId: test.id, testName: test.name, definition: test, mode: runMode,
      startedAt: result.startT ?? Date.now(), result, notes: '',
    };
    if (runCar.current) run.car = { ...runCar.current };
    const from = (result.startT ?? 0) - 3000;
    const to = (result.endT ?? Date.now()) + 1500;
    if (ADVANCED_TIMING && fz.enabled) {
      // Keep the motion-sensor data with the run so it can be exported and re-analysed.
      const imu = packImu(fz.engine.log.range(samplesOverride?.[0]?.t ?? from, to), forward ?? fz.engine.forward);
      if (imu) run.imu = imu;
    }
    const src = samplesOverride ?? history.current.filter((s) => s.t >= from && s.t <= to);
    await saveRun(run, src.map((s) => ({ t: s.t, lat: s.lat, lon: s.lon, accuracy: s.accuracy, rawSpeed: s.rawSpeed, speed: s.speed, speedSource: s.speedSource ?? 'gps', heading: s.heading, altitude: s.altitude })));
    setLastRun(run);
    if (settings.novaPerfCallouts && result.completed && result.elapsedS != null) {
      const prevPb = personalBest(ofCar(allRuns ?? [], cars, runCar.current?.id ?? null), run.testId);
      const isPb = !prevPb || (prevPb.result.elapsedS ?? Infinity) > result.elapsedS;
      novaSay(novaLines.result(test.name.replace('–', ' to '), result.elapsedS.toFixed(2), isPb && result.quality.grade !== 'invalid'), 'alert');
    }
    toast(result.completed ? `${test.name}: ${result.elapsedS?.toFixed(2)} s saved` : 'Run saved (incomplete)');
  }

  const arm = (c: CrewCar | null) => {
    runCar.current = c;
    gps.start();
    if (fz.enabled && fz.access === 'needs-permission') void fz.requestPermission(); // iPhone: needs this tap
    detector.current = new RunDetector(test, analyzeOpts);
    prevState.current = '';
    setStatus(detector.current.status);
    setLastRun(null);
    setArmed(true);
  };
  const disarm = () => { setArmed(false); setStatus(null); setRunningSince(null); detector.current = null; };

  // Nova voice commands: "Hey NOVA, start a test 0 to 100" / "cancel".
  const [voiceArm, setVoiceArm] = useState<string | null>(null);
  const busState = useRef({ armed, manualRunning, disarm, asking });
  busState.current = { armed, manualRunning, disarm, asking };
  useEffect(() => {
    if (!NOVA_VOICE) return;
    return novaBus.register((c) => {
      const b = busState.current;
      if (c.type === 'cancel') {
        if (b.asking) { setAsking(null); novaSay(novaLines.cancelled(), 'alert', true); return true; }
        if (!b.armed) return false;
        b.disarm();
        novaSay(novaLines.cancelled(), 'alert', true);
        return true;
      }
      if (b.armed || b.manualRunning) { novaSay(novaLines.runBusy(), 'alert', true); return true; }
      setMode('auto');
      if (c.testId) setTestId(c.testId);
      setVoiceArm(c.testId || 'current');
      return true;
    });
  }, []);
  useEffect(() => {
    if (!voiceArm) return;
    if (voiceArm !== 'current' && test.id !== voiceArm) return; // wait for the test list / selection to catch up
    setVoiceArm(null);
    if (ask) novaSay(novaLines.whichCar(), 'alert', true);
    withCar((c) => {
      arm(c);
      // Always confirm a voice-armed test out loud, even with performance call-outs off.
      if (!settings.novaPerfCallouts) novaSay(novaLines.armed(test.name.replace('–', ' to ')), 'alert', true);
    });
  }, [voiceArm, test.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const manualStart = (c: CrewCar | null) => {
    runCar.current = c;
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
    let fwd: V3 | null = null;
    if (r.completed && ADVANCED_TIMING && r.startT != null) {
      const imu = fz.enabled ? fz.engine.log.range(r.startT - 4000, (r.endT ?? Date.now()) + 500) : [];
      const rt = retimeRun(r, buf, test, settings.launchThresholdKmh, imu, fz.engine.forward);
      r = rt.result; fwd = rt.forward;
    }
    if (!r.completed) r = manualSegmentSummary(buf, analyzeOpts);
    await persist(r, 'manual', buf, fwd);
  };

  const pbFor = (t: TestDefinition) => personalBest(runs, t.id);
  const liveElapsed = runningSince ? (Date.now() - runningSince) / 1000 : status?.elapsedS ?? 0;
  const stateLabel = manualRunning ? 'running' : status?.state ?? 'idle';
  const gpsOk = gps.status === 'active';
  const best = bestRuns(runs, test.id);
  const pb = best[0] ?? null;

  return (
    <div className="page">
      <div>
        <h1 className="page-title">Performance tests</h1>
        <div className="page-sub">{TRACK_TEXT}</div>
      </div>

      <div className="two-col">
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="card-title" style={{ margin: 0 }}>{test.name} <FusionBadge /></div>
          <div style={{ width: 200 }}>
            <Segmented<RunMode> ariaLabel="Timing mode" value={mode} onChange={(m) => { if (!armed && !manualRunning) setMode(m); }}
              options={[{ value: 'auto', label: 'AUTO' }, { value: 'manual', label: 'MANUAL' }]} />
          </div>
        </div>

        {!gpsOk && <Banner kind="warn">{gps.status === 'denied' ? 'Location permission denied — enable it in browser settings.' : gps.status === 'idle' ? 'GPS is off. Arming a test will request location access.' : 'Waiting for a GPS fix…'}</Banner>}

        <div className={`run-state ${stateLabel}`} style={{ marginTop: 12 }}>
          {manualRunning ? 'Manual timing' : status ? status.message : mode === 'auto' ? 'Not armed' : 'Ready for manual timing'}
        </div>
        <div className="run-timer num" style={{ margin: '8px 0' }}>{(stateLabel === 'completed' && status?.result ? status.result.elapsedS ?? 0 : liveElapsed).toFixed(2)}<span className="muted" style={{ fontSize: 22 }}> s</span>{stateLabel === 'completed' && status?.result?.uncertaintyS != null && <span className="muted" style={{ fontSize: 18 }}> ±{status.result.uncertaintyS.toFixed(2)}</span>}</div>
        <div style={{ maxWidth: 240, margin: '0 auto' }}>
          <Speedometer speedMs={fresh && gps.sample ? gps.sample.speed : null} peakMs={0} unit={settings.speedUnit} compact showPeak={false} label={`${settings.speedUnit === 'mph' ? 'mph' : 'km/h'} · raw GPS`} />
        </div>

        <div className="row arm-row" style={{ marginTop: 12 }}>
          {mode === 'auto' && !armed && <button className="btn btn-primary btn-lg grow" onClick={() => withCar(arm)} disabled={gps.status === 'denied' || gps.status === 'unsupported'}><IconFlag /> ARM AUTO-DETECT</button>}
          {mode === 'auto' && armed && <button className="btn btn-lg grow" onClick={disarm}>CANCEL</button>}
          {mode === 'manual' && !manualRunning && <button className="btn btn-primary btn-lg grow" onClick={() => withCar(manualStart)} disabled={!gpsOk}>START</button>}
          {mode === 'manual' && manualRunning && <button className="btn btn-primary btn-lg grow" onClick={manualStop}>STOP</button>}
          {SHOW_RECALIBRATE && <RecalibrateButton fz={fz} busy={armed || manualRunning} speedMs={fresh && gps.sample ? gps.sample.speed : null} />}
        </div>
        <div className="tiny dim" style={{ marginTop: 10, lineHeight: 1.5 }}>
          {mode === 'auto'
            ? (test.kind === 'distance' || (test.fromKmh ?? 0) === 0)
              ? `Auto: come to a complete stop; timing starts when speed rises above ${settings.launchThresholdKmh} km/h and stops at the target. Rollout is not applied.`
              : `Auto: drive below ${test.fromKmh} km/h; timing starts as you accelerate through ${test.fromKmh} and stops at ${test.toKmh} km/h.`
            : 'Manual: tap START and STOP. The selected test is detected inside the window using recorded GPS samples; if it is not completed, the window is saved as an incomplete run.'}
        </div>
      </div>

        <div className="col" style={{ gap: 14 }}>
      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}>Select test</div>
          <button className="btn btn-sm btn-ghost" onClick={() => setShowCustom(true)}><IconPlus /> Custom</button>
        </div>
        {ask && <select className="select" aria-label="Show personal bests for" style={{ marginBottom: 10 }} value={car!.id} disabled={armed || manualRunning} onChange={(e) => choose(cars.find((c) => c.id === e.target.value)!)}>{cars.map((c) => <option key={c.id} value={c.id}>PBs for {carWithBuild(c)}</option>)}</select>}
        <div className="test-grid">
          {tests.map((t) => {
            const p = pbFor(t);
            return (
              <button key={t.id} className={`test-btn ${t.id === testId ? 'on' : ''}`} onClick={() => { if (!armed && !manualRunning) setTestId(t.id); }} disabled={armed || manualRunning}>
                <div className="row-between"><span className="n">{t.name}</span>{!t.builtIn && <span className="chip dim" style={{ padding: '1px 6px' }}>custom</span>}</div>
                <div className="pb">{p ? <>PB <b className="num">{p.result.elapsedS!.toFixed(2)} s</b></> : 'No PB yet'}</div>
              </button>
            );
          })}
        </div>
        {!test.builtIn && !armed && (
          <button className="btn btn-sm btn-danger" style={{ marginTop: 10 }} onClick={async () => { await deleteTestDefinition(test.id); setTestId('0-100'); }}><IconTrash /> Delete custom test</button>
        )}
      </div>

      {lastRun && <LastResult run={lastRun} onOpen={() => navigate(`/history/run/${lastRun.id}`)} pb={pb} />}

      {best.length > 0 && (
        <div className="card">
          <div className="card-title">Best runs · {test.name}</div>
          <BestList rows={runRows(best, lastRun?.id)} />
        </div>
      )}

        </div>
      </div>

      <p className="tiny dim" style={{ lineHeight: 1.5 }}>{GPS_DISCLAIMER} Typical phone GPS updates about once per second. Runs with gaps, poor accuracy or position-derived speed are flagged.</p>

      {asking && <CarPicker cars={cars} onPick={asking} onClose={() => setAsking(null)} />}
      {showCustom && <CustomTestModal onClose={() => setShowCustom(false)} onSaved={(id) => { setTestId(id); setShowCustom(false); }} />}
    </div>
  );
}

function LastResult({ run, onOpen, pb }: { run: PerformanceRun; onOpen: () => void; pb: PerformanceRun | null }) {
  const isPb = pb?.id === run.id;
  const { settings } = useSettings();
  const r = run.result;
  return (
    <div className="card red-edge">
      <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Last result</div><div className="row">{isPb && <span className="pb-badge">PB</span>}<QualityChip grade={r.quality.grade} /></div></div>
      {r.completed ? (
        <div className="tiles three" style={{ marginTop: 10 }}>
          <Tile label="Time" value={r.elapsedS!.toFixed(2)} unit={r.uncertaintyS != null ? `s ±${r.uncertaintyS.toFixed(2)}` : 's'} sub={timingNote(r)} />
          <Tile label={run.definition.kind === 'distance' ? 'Trap' : 'Distance'} value={run.definition.kind === 'distance' ? fmtSpeed((r.trapSpeedKmh ?? 0) / 3.6, settings.speedUnit, 1) : `${r.distanceM?.toFixed(0)} m`} />
          <Tile label="Avg accel" value={r.avgAccelMs2 != null ? (r.avgAccelMs2 / 9.80665).toFixed(2) : '--'} unit="g" />
        </div>
      ) : <p className="small muted" style={{ marginTop: 8 }}>{r.failureReason}</p>}
      {r.completed && <div style={{ marginTop: 14 }}><RunReport run={run} pb={pb} /></div>}
      {r.quality.issues.length > 0 && <ul className="tiny dim" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{r.quality.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      <button className="btn btn-block" style={{ marginTop: 10 }} onClick={onOpen}>View details, map & share card</button>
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

