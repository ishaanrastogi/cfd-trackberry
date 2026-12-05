import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { deleteTrip, getTripSamples } from '../database/repo';
import { useSettings } from '../hooks/settings';
import { RouteMap } from '../components/RouteMap';
import { XYChart } from '../components/Charts';
import { EmptyState, Modal, Tile, toast } from '../components/ui';
import { IconBack, IconDownload, IconEdit, IconRoute, IconTrash } from '../components/Icons';
import { fmtDateTime, fmtDuration } from '../utils/format';
import { distanceFromM, distanceLabel, speedFromMs, speedLabel } from '../utils/units';
import { tripSpeedDistance, tripSpeedTime } from '../utils/series';
import { downloadText, toCsv } from '../utils/csv';
import { vehicleTitle } from '../utils/vehicleSummary';

export default function TripDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const [confirm, setConfirm] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const data = useLiveQuery(async () => {
    if (!id) return null;
    const trip = await db.trips.get(id);
    if (!trip) return null;
    const samples = await getTripSamples(id);
    const vehicle = trip.vehicleId ? await db.vehicles.get(trip.vehicleId) : null;
    return { trip, samples, vehicle };
  }, [id]);
  if (data === undefined) return <div className="page muted">Loading…</div>;
  if (data === null) return <div className="page"><EmptyState icon={<IconRoute />} title="Trip not found" action={<Link className="btn" to="/history">Back</Link>} /></div>;
  const { trip, samples, vehicle } = data;
  const u = settings.speedUnit;

  const exportCsv = () => downloadText(toCsv(samples.map((s) => ({
    time_iso: new Date(s.t).toISOString(), lat: s.lat, lon: s.lon, accuracy_m: s.accuracy, raw_speed_ms: s.rawSpeed ?? '', speed_ms: s.speed, speed_source: s.speedSource,
    filtered_speed_ms: s.filteredSpeed.toFixed(3), heading_deg: s.heading ?? '', cum_distance_m: s.cumDistance.toFixed(1), segment: s.segment, after_gap: s.afterGap,
  }))), `hct-trip-${trip.id}.csv`, 'text/csv');
  const exportJson = () => downloadText(JSON.stringify({ app: "Henry's Car Telemetry", trip, samples: samples.map(({ seq: _s, ...r }) => r) }, null, 2), `hct-trip-${trip.id}.json`, 'application/json');

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ fontSize: 18, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{trip.name}</h1>
          <div className="page-sub">{fmtDateTime(trip.startedAt)} · {vehicle ? vehicleTitle(vehicle) : 'No vehicle'}</div>
        </div>
        <button className="icon-btn" onClick={() => setRenaming(trip.name)} aria-label="Rename"><IconEdit /></button>
        <button className="icon-btn" onClick={() => setConfirm(true)} aria-label="Delete"><IconTrash /></button>
      </div>
      <div className="tiles">
        <Tile label="Distance" value={distanceFromM(trip.distanceM, settings.distanceUnit).toFixed(2)} unit={distanceLabel(settings.distanceUnit)} />
        <Tile label="Time" value={fmtDuration(trip.durationS)} sub="pauses excluded" />
        <Tile label="Average speed" value={speedFromMs(trip.avgSpeed, u).toFixed(1)} unit={speedLabel(u)} />
        <Tile label="Max speed" value={speedFromMs(trip.maxSpeed, u).toFixed(1)} unit={speedLabel(u)} />
      </div>
      <div className="tiny dim">{trip.sampleCount} GPS samples · {trip.gapCount} signal gap(s) · ended {fmtDateTime(trip.endedAt)}</div>
      <RouteMap points={samples.map((s) => ({ lat: s.lat, lon: s.lon, speed: s.speed, segment: s.segment }))} />
      <div className="card"><div className="card-title">Speed vs time</div><XYChart series={[{ label: 'Speed', points: tripSpeedTime(samples, u) }]} xLabel="min" yLabel={speedLabel(u)} yMin={0} fill /></div>
      <div className="card"><div className="card-title">Speed vs distance</div><XYChart series={[{ label: 'Speed', points: tripSpeedDistance(samples, u, settings.distanceUnit === 'km') }]} xLabel={distanceLabel(settings.distanceUnit)} yLabel={speedLabel(u)} yMin={0} /></div>
      <div className="row"><button className="btn grow" onClick={exportCsv}><IconDownload /> CSV</button><button className="btn grow" onClick={exportJson}><IconDownload /> JSON</button></div>

      {confirm && (
        <Modal title="Delete trip?" onClose={() => setConfirm(false)}>
          <p className="small muted">This permanently removes the trip and its {samples.length} GPS samples from this device.</p>
          <div className="row" style={{ marginTop: 14 }}><button className="btn grow" onClick={() => setConfirm(false)}>Cancel</button><button className="btn btn-danger grow" onClick={async () => { await deleteTrip(trip.id); toast('Trip deleted'); navigate('/history'); }}>Delete</button></div>
        </Modal>
      )}
      {renaming != null && (
        <Modal title="Rename trip" onClose={() => setRenaming(null)}>
          <input className="input" value={renaming} onChange={(e) => setRenaming(e.target.value)} autoFocus />
          <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={async () => { await db.trips.update(trip.id, { name: renaming.trim() || trip.name }); setRenaming(null); }}>Save</button>
        </Modal>
      )}
    </div>
  );
}
