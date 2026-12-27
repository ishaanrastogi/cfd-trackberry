import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { bestRuns, deleteRun, getRunSamples, setCar } from '../database/repo';
import { CarField } from '../components/CarPicker';
import { useCars } from '../hooks/cars';
import { carIdOf, ofCar } from '../utils/cars';
import { useSettings } from '../hooks/settings';
import { XYChart } from '../components/Charts';
import { BestList, RunReport, runRows } from '../components/DriveReport';
import { ResultCard } from '../components/ResultCard';
import { RouteMap } from '../components/RouteMap';
import { Banner, EmptyState, Modal, QualityChip, Tile, toast } from '../components/ui';
import { IconBack, IconDownload, IconFlag, IconShare, IconTrash } from '../components/Icons';
import { GPS_DISCLAIMER } from '../components/SafetyNotice';
import { nodeToPng, savePng, sharePng } from '../services/share';
import { ShareLong } from '../components/ShareLong';
import { timingNote } from '../utils/fusedRun';
import { ExportZip } from '../components/ExportZip';
import { fmtDateTime } from '../utils/format';
import { speedFromKmh, speedLabel } from '../utils/units';
import { accelTime, speedDistance, speedTime } from '../utils/series';
import { downloadText, toCsv } from '../utils/csv';

export default function RunDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { cars } = useCars();
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const pngRef = useRef<Blob | null>(null);
  const data = useLiveQuery(async () => {
    if (!id) return null;
    const run = await db.runs.get(id);
    if (!run) return null;
    const [samples, allRuns] = await Promise.all([
      getRunSamples(id),
      db.runs.where('testId').equals(run.testId).toArray(),
    ]);
    return { run, samples, allRuns };
  }, [id]);
  // Pre-render the share image so the native share sheet opens straight from the tap
  // (iOS Safari rejects navigator.share if slow async work happens first). Rendering twice
  // works around Safari drawing embedded images blank on the first pass.
  const runId = data?.run.id;
  // The card shows the car and the PB label, so draw it again when either changes.
  const cardKey = data && [data.run.car?.make, data.run.car?.model, bestRuns(ofCar(data.allRuns, cars, carIdOf(data.run, cars)), data.run.testId)[0]?.id].join('|');
  useEffect(() => {
    pngRef.current = null;
    if (!runId) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        if (!cardRef.current) return;
        await nodeToPng(cardRef.current);
        if (!cardRef.current || cancelled) return;
        pngRef.current = await nodeToPng(cardRef.current);
      } catch { /* rendered on demand instead */ }
    }, 400);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [runId, cardKey, settings.speedUnit]);

  if (data === undefined) return <div className="page muted">Loading…</div>;
  if (data === null) return <div className="page"><EmptyState icon={<IconFlag />} title="Run not found" action={<Link className="btn" to="/history">Back</Link>} /></div>;
  const { run, samples, allRuns } = data;
  const r = run.result;
  const u = settings.speedUnit;
  const best = bestRuns(ofCar(allRuns, cars, carIdOf(run, cars)), run.testId);
  const pb = best[0] ?? null;
  const isPb = pb?.id === run.id;
  const t0 = r.startT ?? samples[0]?.t ?? run.startedAt;
  const chartSamples = samples.map((s) => ({ t: s.t, speed: s.speed }));
  const fmtKmh = (k: number | null) => (k == null ? '--' : `${speedFromKmh(k, u).toFixed(1)}`);
  // Whole numbers keep both speeds on one line; the exact finish speed is in the trap speed tile.
  const wholeKmh = (k: number | null) => (k == null ? '--' : `${Math.round(speedFromKmh(k, u))}`);
  const filename = `CFD-Trackberry-${run.testName.replace(/[^\w]+/g, '_')}-${new Date(run.startedAt).toISOString().slice(0, 10)}.png`;

  const doShare = async (mode: 'share' | 'save') => {
    if (!cardRef.current) return;
    setBusy(true);
    try {
      const blob = pngRef.current ?? await nodeToPng(cardRef.current);
      if (mode === 'save') { savePng(blob, filename); toast('Image saved'); }
      else { const res = await sharePng(blob, filename, "CFD TRACKBERRY", `${run.testName}: ${r.elapsedS?.toFixed(2)} s`); if (res === 'downloaded') toast('Sharing not supported — image downloaded'); }
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow">
          <h1 className="page-title" style={{ fontSize: 20 }}>{run.testName} {isPb && <span className="pb-badge" style={{ verticalAlign: 'middle' }}>PB</span>}</h1>
          <div className="page-sub">{fmtDateTime(run.startedAt)} · {run.mode}</div>
        </div>
        <button className="icon-btn" onClick={() => setConfirm(true)} aria-label="Delete run"><IconTrash /></button>
      </div>

      <CarField car={run.car} cars={cars} onChange={(c) => setCar([{ kind: 'run', id: run.id }], c)} />

      {!r.completed && <Banner kind="warn"><strong>Incomplete run.</strong> {r.failureReason}</Banner>}

      <div className="card">
        <div className="card-title">{isPb ? 'Your best run' : 'Run report'}</div>
        <RunReport run={run} pb={pb} fallback={<div className="small muted">Not enough GPS samples were saved to chart this run.</div>} />
      </div>

      <div className="tiles uniform">
        <Tile label="Elapsed" value={r.elapsedS != null ? r.elapsedS.toFixed(2) : '--'} unit={r.uncertaintyS != null ? `s ±${r.uncertaintyS.toFixed(2)}` : 's'} sub={r.fusion?.mode ? timingNote(r) : r.startEstimated || r.endEstimated ? `${[r.startEstimated && 'start', r.endEstimated && 'finish'].filter(Boolean).join(' & ')} interpolated (est.)` : 'sample timestamps'} />
        <Tile label="Trap speed" value={fmtKmh(r.trapSpeedKmh)} unit={speedLabel(u)} />
        <Tile label="Start → finish" value={`${wholeKmh(r.startSpeedKmh)} → ${wholeKmh(r.endSpeedKmh)}`} unit={speedLabel(u)} />
        <Tile label="Distance" value={r.distanceM != null ? r.distanceM.toFixed(1) : '--'} unit="m" />
        <Tile label="Peak speed" value={fmtKmh(r.peakSpeedKmh)} unit={speedLabel(u)} />
        <Tile label="Accel avg / peak" value={`${r.avgAccelMs2 != null ? (r.avgAccelMs2 / 9.80665).toFixed(2) : '--'} / ${r.peakAccelMs2 != null ? (r.peakAccelMs2 / 9.80665).toFixed(2) : '--'}`} unit="g" />
      </div>

      {r.fusion && (
        <div className="tiny dim">
          {r.fusion.mode === 'interpolated' ? 'Timed between GPS points (no usable motion data)' : 'Timing sharpened with motion sensors'}
          {r.uncertaintyS != null && <> · error range ±{r.uncertaintyS.toFixed(2)} s</>}
          {r.fusion.startShiftS != null && <> · launch {r.fusion.startShiftS > 0 ? '+' : ''}{r.fusion.startShiftS.toFixed(2)} s</>}
          {r.fusion.endShiftS != null && <> · finish {r.fusion.endShiftS > 0 ? '+' : ''}{r.fusion.endShiftS.toFixed(2)} s</>}
          {r.fusion.gpsElapsedS != null && <> · GPS-only time {r.fusion.gpsElapsedS.toFixed(2)} s</>}
        </div>
      )}

      <div className="card">
        <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Data quality</div><QualityChip grade={r.quality.grade} /></div>
        <dl className="kv" style={{ marginTop: 10 }}>
          <dt>Score</dt><dd>{r.quality.score}/100</dd>
          <dt>GPS accuracy (avg / worst)</dt><dd>{r.quality.avgAccuracy.toFixed(1)} / {r.quality.worstAccuracy.toFixed(1)} m</dd>
          <dt>Sample interval (avg)</dt><dd>{r.quality.avgIntervalS.toFixed(3)} s ({r.quality.avgIntervalS > 0 ? (1 / r.quality.avgIntervalS).toFixed(1) : '--'} Hz)</dd>
          <dt>Largest gap</dt><dd>{r.quality.maxGapS.toFixed(2)} s</dd>
          <dt>Samples in run</dt><dd>{r.quality.sampleCount}</dd>
          <dt>Position-derived speed samples</dt><dd>{r.quality.derivedSpeedSamples}</dd>
        </dl>
        {r.quality.issues.length > 0 && <ul className="small muted" style={{ margin: '10px 0 0', paddingLeft: 18 }}>{r.quality.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      </div>

      {best.length > 1 && (
        <div className="card">
          <div className="card-title">Best runs · {run.testName}</div>
          <BestList rows={runRows(best, run.id)} />
        </div>
      )}

      <details className="more">
        <summary>More charts</summary>
        <div className="more-body">
          <div><div className="card-title">Speed vs time</div><XYChart series={[{ label: 'Speed', points: speedTime(chartSamples, t0, u) }]} xLabel="s" yLabel={speedLabel(u)} fill /></div>
          <div><div className="card-title">Speed vs distance</div><XYChart series={[{ label: 'Speed', points: speedDistance(chartSamples, t0, u) }]} xLabel="m" yLabel={speedLabel(u)} /></div>
          <div><div className="card-title">Acceleration vs time</div><XYChart series={[{ label: 'Accel', points: accelTime(chartSamples, t0) }]} xLabel="s" yLabel="g" /><div className="tiny dim">Raw sample-to-sample acceleration; noisy at low GPS rates.</div></div>
        </div>
      </details>
      {samples.length > 1 && <RouteMap points={samples.map((s) => ({ lat: s.lat, lon: s.lon, speed: s.speed }))} height={200} />}

      {r.completed && (
        <div className="card">
          <div className="card-title">Share card</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <ResultCard ref={cardRef} run={run} samples={samples} isPb={isPb} unit={u} />
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-primary grow" disabled={busy} onClick={() => doShare('share')}><IconShare /> Share</button>
            <button className="btn grow" disabled={busy} onClick={() => doShare('save')}><IconDownload /> Save PNG</button>
          </div>
        </div>
      )}

      <ShareLong
        renderKey={`${run.id}-${samples.length}-${u}-${isPb}`}
        filename={filename.replace('.png', '-long.png')}
        text={`${run.testName}: ${r.elapsedS?.toFixed(2) ?? '--'} s`}
        contents="the time, splits, speeds, the speed graph and the route"
        build={() => ({
          kind: isPb ? 'Performance run · personal best' : 'Performance run',
          title: run.testName,
          subtitle: fmtDateTime(run.startedAt),
          hero: { label: r.completed ? 'Time' : 'Incomplete run', value: r.elapsedS != null ? r.elapsedS.toFixed(2) : '--', unit: r.uncertaintyS != null ? `s ±${r.uncertaintyS.toFixed(2)}` : 's' },
          stats: [
            { label: 'Trap speed', value: fmtKmh(r.trapSpeedKmh), unit: speedLabel(u) },
            { label: 'Peak speed', value: fmtKmh(r.peakSpeedKmh), unit: speedLabel(u) },
            { label: 'Distance', value: r.distanceM != null ? r.distanceM.toFixed(0) : '--', unit: 'm' },
            { label: 'Peak accel', value: r.peakAccelMs2 != null ? (r.peakAccelMs2 / 9.80665).toFixed(2) : '--', unit: 'g' },
          ],
          route: samples.length > 1 ? { points: samples.map((s) => ({ lat: s.lat, lon: s.lon, speed: s.speed })) } : undefined,
          chart: { title: 'Speed over time', points: speedTime(chartSamples, t0, u), xLabel: 'seconds', yLabel: speedLabel(u) },
          table: r.splits.length ? { title: 'Splits', rows: r.splits.map((s) => ({ left: s.label, right: `${s.elapsedS.toFixed(2)} s`, note: s.estimated ? 'est.' : undefined })) } : undefined,
          footnote: `GPS quality ${r.quality.grade} (${r.quality.score}/100). Phone GPS, times are approximate.`,
        })}
      />

      <div className="row">
        <button className="btn grow" onClick={() => downloadText(toCsv(samples.map((s) => ({ time_iso: new Date(s.t).toISOString(), t_rel_s: ((s.t - t0) / 1000).toFixed(3), lat: s.lat, lon: s.lon, accuracy_m: s.accuracy, raw_speed_ms: s.rawSpeed ?? '', speed_ms: s.speed, speed_source: s.speedSource, heading: s.heading ?? '', altitude_m: s.altitude ?? '' }))), `trackberry-run-${run.id}.csv`, 'text/csv')}><IconDownload /> CSV</button>
        <button className="btn grow" onClick={() => downloadText(JSON.stringify({ app: "CFD TRACKBERRY", run, samples: samples.map(({ seq: _s, ...x }) => x) }, null, 2), `trackberry-run-${run.id}.json`, 'application/json')}><IconDownload /> JSON</button>
        <Link className="btn grow" to={`/history/compare?ids=${run.id}${pb && pb.id !== run.id ? ',' + pb.id : ''}`}>Compare</Link>
      </div>
      <div className="card">
        <div className="card-title">Export this run</div>
        <ExportZip label="Export run (zip: CSV, JSON, Excel)" prepare={(m) => m.exportOne({ kind: 'run', id: run.id })} />
      </div>
      <div className="tiny dim">{GPS_DISCLAIMER}</div>

      {confirm && (
        <Modal title="Delete run?" onClose={() => setConfirm(false)}>
          <p className="small muted">This permanently removes this run and its GPS samples.</p>
          <div className="row" style={{ marginTop: 14 }}><button className="btn grow" onClick={() => setConfirm(false)}>Cancel</button><button className="btn btn-danger grow" onClick={async () => { await deleteRun(run.id); toast('Run deleted'); navigate('/history'); }}>Delete</button></div>
        </Modal>
      )}
    </div>
  );
}
