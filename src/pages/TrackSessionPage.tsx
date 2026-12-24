import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { useSettings } from '../hooks/settings';
import { LapMap } from '../components/LapMap';
import { TrackBestCard } from '../components/TrackBestCard';
import { useTracks } from '../hooks/tracks';
import { useCars } from '../hooks/cars';
import { CarField } from '../components/CarPicker';
import { setCar } from '../database/repo';
import { carIdOf, tracksOfCar } from '../utils/cars';
import { EmptyState, Modal, Tile, toast } from '../components/ui';
import { IconBack, IconDownload, IconFlag, IconTrash } from '../components/Icons';
import { fmtDateTime } from '../utils/format';
import { fmtLapTime, lapPoints } from '../utils/laps';
import { ShareLong } from '../components/ShareLong';
import { ExportZip } from '../components/ExportZip';
import { fmtDuration } from '../utils/format';
import type { LongImageSpec } from '../services/longImage';
import { speedFromMs, speedLabel } from '../utils/units';
import { downloadText, toCsv } from '../utils/csv';

export default function TrackSessionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const [confirm, setConfirm] = useState(false);
  const session = useLiveQuery(async () => (id ? (await db.trackSessions.get(id)) ?? null : null), [id]);
  const allTracks = useTracks();
  const { cars } = useCars();
  if (session === undefined) return <div className="page muted">Loading…</div>;
  if (session === null) return <div className="page"><EmptyState icon={<IconFlag />} title="Session not found" action={<Link className="btn" to="/history">Back</Link>} /></div>;
  const u = settings.speedUnit;
  const tracks = allTracks && tracksOfCar(allTracks, cars, carIdOf(session, cars));
  const times = session.laps.map((l) => l.timeS);
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  const top = session.points.reduce((m, p) => Math.max(m, p.speed), 0);
  const exportCsv = () => downloadText(toCsv(session.laps.map((l) => ({ lap: l.n, time_s: l.timeS.toFixed(3), start: new Date(l.startT).toISOString(), end: new Date(l.endT).toISOString(), estimated: l.estimated }))), `trackberry-track-${session.id}.csv`, 'text/csv');

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ fontSize: 20 }}>Track session</h1>
          <div className="page-sub">{fmtDateTime(session.startedAt)}</div>
        </div>
        <button className="icon-btn" onClick={() => setConfirm(true)} aria-label="Delete"><IconTrash /></button>
      </div>
      <CarField car={session.car} cars={cars} onChange={(c) => setCar([{ kind: 'track', id: session.id }], c)} />
      <div className="tiles">
        <Tile label="Best lap" value={fmtLapTime(session.bestLapS)} />
        <Tile label="Average lap" value={fmtLapTime(avg)} />
        <Tile label="Laps" value={session.laps.length} />
        <Tile label="Top speed" value={Math.round(speedFromMs(top, u))} unit={speedLabel(u)} />
      </div>
      <ShareLong
        renderKey={`${session.id}-${session.laps.length}-${u}`}
        filename={`CFD-Trackberry-track-${new Date(session.startedAt).toISOString().slice(0, 10)}.png`}
        text={`Best lap ${fmtLapTime(session.bestLapS)} (${session.laps.length} laps)`}
        contents="the best lap on a map, your best and average lap, every lap time and the speed graph"
        build={(): LongImageSpec => {
          const best = session.laps.reduce<typeof session.laps[number] | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
          const bp = best ? lapPoints(session.points, best) : session.points;
          const sprint = !!session.finish;
          return {
            kind: sprint ? 'Track session · sprint' : 'Track session',
            title: session.name.startsWith('Track session') ? 'Track session' : session.name,
            subtitle: fmtDateTime(session.startedAt),
            hero: { label: sprint ? 'Best run' : 'Best lap', value: fmtLapTime(session.bestLapS) },
            stats: [
              { label: sprint ? 'Runs' : 'Laps', value: String(session.laps.length) },
              { label: sprint ? 'Average run' : 'Average lap', value: fmtLapTime(avg) },
              { label: 'Top speed', value: String(Math.round(speedFromMs(top, u))), unit: speedLabel(u) },
              { label: 'Session time', value: fmtDuration(Math.max(0, (session.endedAt - session.startedAt) / 1000)) },
            ],
            route: { points: bp.map((p) => ({ lat: p.lat, lon: p.lon, speed: p.speed })), background: session.points.map((p) => ({ lat: p.lat, lon: p.lon })), gate: session.gate, finish: session.finish ?? null, caption: best ? `${sprint ? 'Run' : 'Lap'} ${best.n}, the best one` : undefined },
            chart: bp.length > 1 ? { title: `Speed on the best ${sprint ? 'run' : 'lap'}`, points: bp.map((p) => ({ x: (p.t - bp[0].t) / 1000, y: speedFromMs(p.speed, u) })), xLabel: 'seconds', yLabel: speedLabel(u) } : undefined,
            table: { title: sprint ? 'Runs' : 'Lap times', rows: session.laps.slice(0, 40).map((l) => ({ left: `${sprint ? 'Run' : 'Lap'} ${l.n}${best?.n === l.n ? '  ★' : ''}`, right: fmtLapTime(l.timeS), note: best && best.n !== l.n ? `+${(l.timeS - best.timeS).toFixed(2)}` : l.estimated ? 'est.' : undefined, highlight: best?.n === l.n })) },
            footnote: session.laps.length > 40 ? `Showing the first 40 of ${session.laps.length} laps. Phone GPS, times are approximate.` : undefined,
          };
        }}
      />
      <div className="card">
        <div className="card-title">Lap map &amp; report</div>
        <LapMap gate={session.gate} finish={session.finish ?? null} laps={session.laps} points={session.points} unit={u} height={320} session={session} tracks={tracks} />
      </div>
      {(tracks ?? []).filter((g) => g.sessionIds.includes(session.id)).map((g) => <TrackBestCard key={g.key} track={g} currentSession={session.id} />)}
      <div className="card">
        <div className="card-title">Export this session</div>
        <ExportZip label="Export session (zip: CSV, Excel, charts and maps)" prepare={(m) => m.exportOne({ kind: 'track', id: session.id })} />
        <div className="row" style={{ marginTop: 8 }}><button className="btn btn-sm btn-ghost" onClick={exportCsv}><IconDownload /> Laps CSV only</button></div>
      </div>
      <div className="tiny dim">Lap times and lines come from phone GPS (about one point per second on most phones) and are approximate.</div>
      {confirm && (
        <Modal title="Delete this session?" onClose={() => setConfirm(false)}>
          <p className="small muted">The laps and map for this session will be removed from this device.</p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn grow" onClick={() => setConfirm(false)}>Cancel</button>
            <button className="btn btn-danger grow" onClick={async () => { await db.trackSessions.delete(session.id); toast('Session deleted'); navigate('/history'); }}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
