import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { useActiveVehicle, useVehicles } from '../hooks/misc';
import { ConditionChip, EmptyState, toast } from '../components/ui';
import { IconCar, IconCheck, IconPlus } from '../components/Icons';
import { vehicleSubtitle, vehicleTitle, tyreSize } from '../utils/vehicleSummary';
import { Footer } from '../components/Layout';

export default function GaragePage() {
  const vehicles = useVehicles();
  const { vehicle: active, setActive } = useActiveVehicle();
  const navigate = useNavigate();
  const counts = useLiveQuery(async () => {
    const runs = await db.runs.toArray();
    const trips = await db.trips.toArray();
    const m: Record<string, { runs: number; trips: number }> = {};
    for (const r of runs) if (r.vehicleId) (m[r.vehicleId] ??= { runs: 0, trips: 0 }).runs++;
    for (const t of trips) if (t.vehicleId && t.notes !== '__draft__') (m[t.vehicleId] ??= { runs: 0, trips: 0 }).trips++;
    return m;
  }, []);

  return (
    <div className="page">
      <div className="row-between">
        <div>
          <h1 className="page-title">Garage</h1>
          <div className="page-sub">Each vehicle keeps its own trips, runs and personal bests.</div>
        </div>
        <Link to="/garage/new" className="btn btn-primary"><IconPlus /> Add</Link>
      </div>

      {vehicles && vehicles.length === 0 && (
        <EmptyState icon={<IconCar />} title="Your garage is empty" action={
          <div className="col" style={{ width: '100%', maxWidth: 320 }}>
            <Link to="/garage/new" className="btn btn-primary btn-block"><IconPlus /> Add your vehicle</Link>
            <Link to="/garage/example" className="btn btn-ghost btn-block">Start from example (Baleno Zeta)</Link>
          </div>
        }>
          Add a vehicle so trips and performance tests are recorded against it. The example profile is fully editable and only contains the details you provided.
        </EmptyState>
      )}

      <div className="list" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
        {vehicles?.map((v) => {
          const isActive = active?.id === v.id;
          const c = counts?.[v.id];
          return (
            <div key={v.id} className={`veh-card ${isActive ? 'active' : ''}`}>
              <div className="veh-photo" onClick={() => navigate(`/garage/${v.id}`)} style={{ cursor: 'pointer' }}>
                {v.photo ? <img src={v.photo} alt={vehicleTitle(v)} /> : <IconCar />}
                <div style={{ position: 'absolute', top: 10, left: 10 }}><ConditionChip condition={v.condition} /></div>
                {isActive && <div style={{ position: 'absolute', top: 10, right: 10 }}><span className="chip red"><IconCheck width={12} height={12} /> SELECTED</span></div>}
              </div>
              <div className="veh-body">
                <Link to={`/garage/${v.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                  <div className="veh-name">{vehicleTitle(v)}</div>
                  <div className="veh-sub">{vehicleSubtitle(v) || '—'}</div>
                </Link>
                <div className="row wrap tiny dim" style={{ marginTop: 6, gap: 10 }}>
                  {v.engineCode && <span>{v.engineCode}</span>}
                  {v.transmission && <span>{v.transmission}</span>}
                  {tyreSize(v) && <span>{tyreSize(v)}</span>}
                  {v.modProfile && v.condition !== 'stock' && <span className="red">{v.modProfile}</span>}
                </div>
                <div className="row-between" style={{ marginTop: 10 }}>
                  <span className="tiny muted">{c?.trips ?? 0} trips · {c?.runs ?? 0} runs</span>
                  {!isActive ? (
                    <button className="btn btn-sm" onClick={() => { setActive(v.id); toast(`${vehicleTitle(v)} selected`); }}>Select</button>
                  ) : <span className="tiny red">Active vehicle</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <Footer />
    </div>
  );
}
