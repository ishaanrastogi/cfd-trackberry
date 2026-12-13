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
import { fmtDateTime, fmtDuration, fmtDistance } from '../utils/format';
import { distanceFromM, distanceLabel, speedFromMs, speedLabel } from '../utils/units';
import { tripSpeedDistance, tripSpeedTime } from '../utils/series';
import { downloadText, toCsv } from '../utils/csv';
import { ShareLong } from '../components/ShareLong';
import { ExportZip } from '../components/ExportZip';
import { fmtTime } from '../utils/format';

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
    return { trip, samples };
  }, [id]);
  if (data === undefined) return <div className="page muted">Loading…</div>;
  if (data === null) return <div className="page"><EmptyState icon={<IconRoute />} title="Trip not found" action={<Link className="btn" to="/history">Back</Link>} /></div>;
  const { trip, samples } = data;
  const u = settings.speedUnit;

  const exportCsv = () => downloadText(toCsv(samples.map((s) => ({
    time_iso: new Date(s.t).toISOString(), lat: s.lat, lon: s.lon, accuracy_m: s.accuracy, raw_speed_ms: s.rawSpeed ?? '', speed_ms: s.speed, speed_source: s.speedSource,
    filtered_speed_ms: s.filteredSpeed.toFixed(3), heading_deg: s.heading ?? '', cum_distance_m: s.cumDistance.toFixed(1), segment: s.segment, after_gap: s.afterGap, estimated_gap: s.gapFill ?? '',
  }))), `trackberry-trip-${trip.id}.csv`, 'text/csv');
  const exportJson = () => downloadText(JSON.stringify({ app: "CFD TRACKBERRY", trip, samples: samples.map(({ seq: _s, ...r }) => r) }, null, 2), `trackberry-trip-${trip.id}.json`, 'application/json');

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ fontSize: 18, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{trip.name}</h1>
          <div className="page-sub">{fmtDateTime(trip.startedAt)}</div>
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
      <ShareLong
        renderKey={`${trip.id}-${trip.name}-${samples.length}-${u}-${settings.distanceUnit}`}
        filename={`CFD-Trackberry-trip-${new Date(trip.startedAt).toISOString().slice(0, 10)}.png`}
        text={`${trip.name}: ${distanceFromM(trip.distanceM, settings.distanceUnit).toFixed(1)} ${distanceLabel(settings.distanceUnit)}, top ${Math.round(speedFromMs(trip.maxSpeed, u))} ${speedLabel(u)}`}
        contents="the route on a map, distance, time, average and top speed, and the speed graph"
        build={() => {
          const step = Math.max(1, Math.ceil(samples.length / 3000));
          const pts = samples.filter((_, i) => i % step === 0 || i === samples.length - 1);
          return {
            kind: 'Trip',
            title: trip.name,
            subtitle: `${fmtDateTime(trip.startedAt)} to ${fmtTime(trip.endedAt)}`,
            hero: { label: 'Distance', value: distanceFromM(trip.distanceM, settings.distanceUnit).toFixed(2), unit: distanceLabel(settings.distanceUnit) },
            stats: [
              { label: 'Time', value: fmtDuration(trip.durationS) },
              { label: 'Top speed', value: speedFromMs(trip.maxSpeed, u).toFixed(0), unit: speedLabel(u) },
              { label: 'Average speed', value: speedFromMs(trip.avgSpeed, u).toFixed(0), unit: speedLabel(u) },
              { label: 'GPS points', value: String(trip.sampleCount) },
            ],
            route: { points: pts.map((s) => ({ lat: s.lat, lon: s.lon, speed: s.speed, segment: s.segment, gapFill: s.gapFill })), caption: trip.estimatedM ? 'Dashed: estimated while the app was in the background' : undefined },
            chart: { title: 'Speed over time', points: tripSpeedTime(samples, u), xLabel: 'minutes', yLabel: speedLabel(u) },
          };
        }}
      />
      <div className="tiny dim">{trip.sampleCount} GPS samples · {trip.gapCount} signal gap(s) · ended {fmtDateTime(trip.endedAt)}</div>
      {!!trip.estimatedGaps && <div className="tiny dim">Includes {fmtDistance(trip.estimatedM ?? 0, settings.distanceUnit)} estimated while the app was in the background ({trip.estimatedGaps} time{trip.estimatedGaps === 1 ? '' : 's'}), shown dashed on the map.</div>}
      <RouteMap points={samples.map((s) => ({ lat: s.lat, lon: s.lon, speed: s.speed, segment: s.segment, gapFill: s.gapFill }))} />
      <div className="card"><div className="card-title">Speed vs time</div><XYChart series={[{ label: 'Speed', points: tripSpeedTime(samples, u) }]} xLabel="min" yLabel={speedLabel(u)} yMin={0} fill /></div>
      <div className="card"><div className="card-title">Speed vs distance</div><XYChart series={[{ label: 'Speed', points: tripSpeedDistance(samples, u, settings.distanceUnit === 'km') }]} xLabel={distanceLabel(settings.distanceUnit)} yLabel={speedLabel(u)} yMin={0} /></div>
      <div className="card">
        <div className="card-title">Export this trip</div>
        <ExportZip label="Export trip (zip: CSV, JSON, Excel)" prepare={(m) => m.exportOne({ kind: 'trip', id: trip.id })} />
        <div className="row" style={{ marginTop: 8 }}><button className="btn btn-sm btn-ghost grow" onClick={exportCsv}><IconDownload /> CSV only</button><button className="btn btn-sm btn-ghost grow" onClick={exportJson}><IconDownload /> JSON only</button></div>
      </div>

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
