import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { useSettings } from '../hooks/settings';
import { LapMap } from '../components/LapMap';
import { EmptyState, Modal, Tile, toast } from '../components/ui';
import { IconBack, IconDownload, IconFlag, IconTrash } from '../components/Icons';
import { fmtDateTime } from '../utils/format';
import { fmtLapTime } from '../utils/laps';
import { speedFromMs, speedLabel } from '../utils/units';
import { downloadText, toCsv } from '../utils/csv';

export default function TrackSessionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const [confirm, setConfirm] = useState(false);
  const session = useLiveQuery(async () => (id ? (await db.trackSessions.get(id)) ?? null : null), [id]);
  if (session === undefined) return <div className="page muted">Loading…</div>;
  if (session === null) return <div className="page"><EmptyState icon={<IconFlag />} title="Session not found" action={<Link className="btn" to="/history">Back</Link>} /></div>;
  const u = settings.speedUnit;
  const times = session.laps.map((l) => l.timeS);
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  const top = session.points.reduce((m, p) => Math.max(m, p.speed), 0);
  const exportCsv = () => downloadText(toCsv(session.laps.map((l) => ({ lap: l.n, time_s: l.timeS.toFixed(3), start: new Date(l.startT).toISOString(), end: new Date(l.endT).toISOString(), estimated: l.estimated }))), `dragy-track-${session.id}.csv`, 'text/csv');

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
      <div className="tiles">
        <Tile label="Best lap" value={fmtLapTime(session.bestLapS)} />
        <Tile label="Average lap" value={fmtLapTime(avg)} />
        <Tile label="Laps" value={session.laps.length} />
        <Tile label="Top speed" value={Math.round(speedFromMs(top, u))} unit={speedLabel(u)} />
      </div>
      <div className="card">
        <div className="card-title">Lap map &amp; speed</div>
        <LapMap gate={session.gate} finish={session.finish ?? null} laps={session.laps} points={session.points} unit={u} height={320} showChart />
      </div>
      <div className="row"><button className="btn btn-sm" onClick={exportCsv}><IconDownload /> Laps CSV</button></div>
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
