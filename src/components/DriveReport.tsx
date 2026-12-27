import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { getRunSamples } from '../database/repo';
import { DriveChart } from './Charts';
import { IconGauge, IconRuler, IconSlope, IconTimer } from './Icons';
import { fmtDate, fmtSlope } from '../utils/format';
import { fmtLapTime } from '../utils/laps';
import { lapPath, lapReport, runReport, withDeltas, type DriveReport } from '../utils/driveReport';
import { fmtTrackLength, type LapRecord } from '../utils/trackRecords';
import { buildTelemetry } from '../utils/trackTelemetry';
import { kmhToMs } from '../utils/units';
import type { PerformanceRun, TrackSession } from '../types';

const signed = (x: number, digits = 2) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(digits)}`;

function Report({ rep, time, speedRange, slope }: { rep: DriveReport; time: { value: string; label: string }; speedRange?: [number, number]; slope: boolean }) {
  const hasDelta = rep.splits.some((g) => g.items.some((s) => s.deltaS != null));
  const third = slope
    ? { value: rep.slopePct != null ? fmtSlope(rep.slopePct) : null, label: 'Slope' }
    : { value: rep.heightRangeM != null ? `${rep.heightRangeM.toFixed(1)} m` : null, label: 'Height change' };
  return (
    <div className="drive-report">
      <DriveChart trace={rep.trace} hasHeight={rep.hasHeight} speedRange={speedRange} />
      {!rep.hasHeight && <div className="tiny dim">{rep.heightStuck ? 'Your phone kept repeating the same height during this recording, so the height and slope could not be measured. The time is still correct.' : 'No height data in this recording.'}</div>}
      <div className="report-stats">
        <div><IconRuler /><b className="num">{rep.distanceM >= 1000 ? fmtTrackLength(rep.distanceM) : `${rep.distanceM.toFixed(1)} m`}</b><span>Distance</span></div>
        <div>{speedRange ? <IconGauge /> : <IconTimer />}<b className="num">{time.value}</b><span>{time.label}</span></div>
        <div><IconSlope /><b className={third.value ? 'num' : 'not-measured'}>{third.value ?? 'Not measured'}</b><span>{third.label}</span></div>
      </div>
      {slope && rep.slopePct != null && rep.slopePct < -1 && <div className="tiny dim">This was downhill, which makes the time quicker than on flat ground.</div>}
      {rep.splits.map((g) => (
        <div key={g.title}>
          <div className="card-title">{g.title}</div>
          <div className="report-splits">
            {g.items.map((s) => (
              <div key={s.label} className={s.total ? 'total' : ''}>
                <span>{s.label}</span>
                <span className="num"><b>{s.timeS >= 60 ? fmtLapTime(s.timeS) : `${s.timeS.toFixed(2)}s`}</b>
                  {s.deltaS != null && <small className={s.deltaS <= 0 ? 'quality-good' : 'quality-poor'}>{signed(s.deltaS)}</small>}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      {hasDelta && <div className="tiny dim">Small numbers are the gap to your personal best: minus is quicker.</div>}
    </div>
  );
}

/** Chart, distance / time / slope and split times for a test run, compared with the PB when it isn't one. */
export function RunReport({ run, pb, fallback = null }: { run: PerformanceRun; pb: PerformanceRun | null; fallback?: ReactNode }) {
  const pbId = pb && pb.id !== run.id ? pb.id : null;
  const samples = useLiveQuery(async () => ({ own: await getRunSamples(run.id), pb: pbId ? await getRunSamples(pbId) : null }), [run.id, pbId]);
  const rep = useMemo(() => {
    if (!samples) return null;
    const own = runReport(run, samples.own);
    return own && withDeltas(own, pbId && pb && samples.pb ? runReport(pb, samples.pb) : null);
  }, [run, pbId, samples]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!samples) return null;
  if (!rep) return <>{fallback}</>;
  const def = run.definition;
  const range: [number, number] = def.kind === 'speed' && run.result.completed ? [kmhToMs(def.fromKmh ?? 0), kmhToMs(def.toKmh ?? 100)] : [0, 0];
  return <Report rep={rep} slope speedRange={range} time={{ value: `${rep.durationS.toFixed(2)} s`, label: run.result.completed ? run.testName : 'Time' }} />;
}

/** The same report for one lap of a track session, compared with the track's PB lap. */
export function LapReport({ session, lapN, pb }: { session: TrackSession; lapN: number; pb: LapRecord | null }) {
  const other = pb && !(pb.sessionId === session.id && pb.n === lapN) ? pb : null;
  const pbSession = useLiveQuery(async () => (other && other.sessionId !== session.id ? (await db.trackSessions.get(other.sessionId)) ?? null : null), [other?.sessionId, session.id]);
  const g = useMemo(() => buildTelemetry(session).g, [session]);
  const sprint = !!session.finish;
  const rep = useMemo(() => {
    const lap = session.laps.find((l) => l.n === lapN);
    if (!lap) return null;
    const src = other ? (other.sessionId === session.id ? session : pbSession) : null;
    const refLap = src?.laps.find((l) => l.n === other!.n);
    return lapReport(session.points, lap, g, sprint, src && refLap ? lapPath(src.points, refLap) : null);
  }, [session, lapN, other, pbSession, g, sprint]);
  if (!rep) return <div className="small muted">Not enough GPS points were recorded for this lap to chart it.</div>;
  return <Report rep={rep} slope={sprint} time={{ value: fmtLapTime(rep.durationS), label: sprint ? `Run ${lapN}` : `Lap ${lapN}` }} />;
}

export interface BestRow { key: string; to: string; time: string; gapS: number; at: number; note?: string; current?: boolean }

/** Ranked best times. The first row is the personal best. */
export function BestList({ rows, max = 5 }: { rows: BestRow[]; max?: number }) {
  return (
    <ol className="best-list">
      {rows.slice(0, max).map((r, i) => (
        <li key={r.key}>
          <Link to={r.to} className={r.current ? 'current' : ''}>
            <span className="rank num">{i + 1}</span>
            <b className="num">{r.time}</b>
            {i === 0 ? <span className="pb-badge">PB</span> : <span className="num dim small">+{r.gapS.toFixed(2)}</span>}
            <span className="when">{r.note ? `${r.note} · ` : ''}{fmtDate(r.at)}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
export function runRows(best: PerformanceRun[], currentId?: string): BestRow[] {
  return best.map((r) => ({ key: r.id, to: `/history/run/${r.id}`, time: `${r.result.elapsedS!.toFixed(2)} s`, gapS: r.result.elapsedS! - best[0].result.elapsedS!, at: r.startedAt, current: r.id === currentId }));
}
export function lapRows(laps: LapRecord[], sprint: boolean, currentSession?: string): BestRow[] {
  return laps.map((l) => ({ key: `${l.sessionId}-${l.n}`, to: `/history/track/${l.sessionId}`, time: fmtLapTime(l.timeS), gapS: l.timeS - laps[0].timeS, at: l.at, note: `${sprint ? 'Run' : 'Lap'} ${l.n}`, current: l.sessionId === currentSession }));
}
