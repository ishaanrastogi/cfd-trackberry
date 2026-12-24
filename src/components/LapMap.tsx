import { memo, useMemo, useState } from 'react';
import { RouteMap, gateEnds, type GateLine } from './RouteMap';
import { LapReport } from './DriveReport';
import { fmtLapTime, lapPoints } from '../utils/laps';
import { speedFromMs, speedLabel } from '../utils/units';
import { findTrack, sameLength, type TrackGroup } from '../utils/trackRecords';
import { lapLength } from '../utils/driveReport';
import type { SpeedUnit, TrackPoint, TrackSession } from '../types';

interface LapLike { n: number; timeS: number; startT: number; endT: number; estimated: boolean }

/**
 * Map of one lap, coloured by speed, with the start/finish line marked.
 * Pills switch between laps; the newest lap is shown by default (and after each new lap).
 * With a session, the lap's report (chart, distance, splits against the track's PB) follows the map.
 * Memoised: the Track screen redraws many times a second.
 */
export const LapMap = memo(function LapMap({ gate, finish = null, laps, points, unit, height = 280, session, tracks }: {
  gate: GateLine; finish?: GateLine | null; laps: LapLike[]; points: TrackPoint[]; unit: SpeedUnit; height?: number; session?: TrackSession | null; tracks?: TrackGroup[];
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const best = laps.reduce<LapLike | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  const lap = laps.find((l) => l.n === picked) ?? laps[laps.length - 1];
  const pts = useMemo(() => (lap ? lapPoints(points, lap) : []), [points, lap]);
  const route = useMemo(() => pts.map((p) => ({ lat: p.lat, lon: p.lon, speed: p.speed })), [pts]);
  const top = pts.reduce((m, p) => Math.max(m, p.speed), 0);
  const gateMemo = useMemo(() => gate, [gate.lat, gate.lon, gate.heading, gate.widthM]); // eslint-disable-line react-hooks/exhaustive-deps
  const finishMemo = useMemo(() => finish, [finish?.lat, finish?.lon, finish?.heading, finish?.widthM]); // eslint-disable-line react-hooks/exhaustive-deps
  const pb = useMemo(() => {
    if (!lap || !tracks) return null;
    const len = lapLength(points, lap);
    const g = findTrack(tracks, { gate: gateMemo, finish: finishMemo }, len);
    return g && sameLength(g.lenM, len) ? g.laps[0] : null;
  }, [tracks, lap, points, gateMemo, finishMemo]);
  if (!lap) return null;
  const isPb = pb != null && session != null && pb.sessionId === session.id && pb.n === lap.n;
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="lap-pills" role="tablist" aria-label="Choose lap">
        {laps.map((l) => (
          <button key={l.n} role="tab" aria-selected={l.n === lap.n} className={l.n === lap.n ? 'on' : ''} onClick={() => setPicked(l.n)}>
            Lap {l.n} · <span className="num">{fmtLapTime(l.timeS)}</span>{best?.n === l.n && <span className="best">★</span>}
          </button>
        ))}
      </div>
      <div className="row-between small">
        <b>Lap {lap.n} <span className="num">{fmtLapTime(lap.timeS)}</span>{lap.estimated ? <span className="dim"> est.</span> : null} {isPb && <span className="pb-badge">PB</span>}</b>
        <span className="muted">{best && best.n !== lap.n ? <>+{(lap.timeS - best.timeS).toFixed(2)} s to best</> : best?.n === lap.n ? 'Best lap' : null}</span>
      </div>
      {route.length < 2
        ? <div className="card small muted">Not enough GPS points were recorded for this lap to draw it.</div>
        : offline
          ? <LapSketch points={route} gate={gateMemo} finish={finishMemo} height={height} legend={`top ${Math.round(speedFromMs(top, unit))} ${speedLabel(unit)}`} />
          : <RouteMap key={`lap-${lap.n}-${route.length}`} points={route} gate={gateMemo} finish={finishMemo} height={height} legend={`top ${Math.round(speedFromMs(top, unit))} ${speedLabel(unit)}`} onTilesError={() => setOffline(true)} />}
      {session && session.laps.some((l) => l.n === lap.n) && <LapReport session={session} lapN={lap.n} pb={pb} />}
    </div>
  );
});

/** Offline fallback (no map tiles, e.g. poor signal at the track): the lap line drawn on its own. */
function LapSketch({ points, gate, finish, height, legend }: { points: { lat: number; lon: number; speed: number }[]; gate: GateLine; finish: GateLine | null; height: number; legend: string }) {
  const ends = gateEnds(gate);
  const fends = finish ? gateEnds(finish) : null;
  const k = Math.cos((gate.lat * Math.PI) / 180);
  const allEnds = fends ? [...ends, ...fends] : ends;
  const xs = [...points.map((p) => p.lon * k), ...allEnds.map((e) => e[0] * k)];
  const ys = [...points.map((p) => p.lat), ...allEnds.map((e) => e[1])];
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const W = 400, H = 300, pad = 24;
  const sc = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-9), (H - 2 * pad) / Math.max(maxY - minY, 1e-9));
  const ox = (W - (maxX - minX) * sc) / 2, oy = (H - (maxY - minY) * sc) / 2;
  const P = (lon: number, lat: number) => [ox + (lon * k - minX) * sc, H - (oy + (lat - minY) * sc)] as const;
  const maxV = Math.max(1, ...points.map((p) => p.speed));
  const minV = Math.min(...points.map((p) => p.speed));
  const col = (v: number) => {
    const f = Math.min(1, Math.max(0, (v - minV) / Math.max(0.5, maxV - minV)));
    const lerp = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
    const c = f < 0.5 ? lerp([56, 189, 248], [245, 184, 61], f * 2) : lerp([245, 184, 61], [255, 90, 31], (f - 0.5) * 2);
    return `rgb(${c.join(',')})`;
  };
  const [g1, g2] = [P(ends[0][0], ends[0][1]), P(ends[1][0], ends[1][1])];
  return (
    <div style={{ position: 'relative', height, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--surface-2)' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Lap line (offline view)">
        {points.slice(1).map((p, i) => {
          const a = P(points[i].lon, points[i].lat), b = P(p.lon, p.lat);
          return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={col((p.speed + points[i].speed) / 2)} strokeWidth={4} strokeLinecap="round" />;
        })}
        <line x1={g1[0]} y1={g1[1]} x2={g2[0]} y2={g2[1]} stroke="#000" strokeWidth={8} />
        <line x1={g1[0]} y1={g1[1]} x2={g2[0]} y2={g2[1]} stroke="#fff" strokeWidth={4} strokeDasharray="4 4" />
        {fends && (() => {
          const [f1, f2] = [P(fends[0][0], fends[0][1]), P(fends[1][0], fends[1][1])];
          return <><line x1={f1[0]} y1={f1[1]} x2={f2[0]} y2={f2[1]} stroke="#000" strokeWidth={8} /><line x1={f1[0]} y1={f1[1]} x2={f2[0]} y2={f2[1]} stroke="#ef4444" strokeWidth={4} /></>;
        })()}
      </svg>
      <div className="map-legend"><span>Slow</span><span className="map-legend-bar" /><span>Fast</span><b className="num">{legend}</b></div>
      <div className="tiny dim" style={{ position: 'absolute', right: 8, bottom: 6 }}>Offline view · map tiles unavailable</div>
    </div>
  );
}
