import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { deleteVehicle, duplicateVehicle, personalBest } from '../database/repo';
import { useActiveVehicle } from '../hooks/misc';
import { useSettings } from '../hooks/settings';
import { ConditionChip, EmptyState, Modal, Tile, toast } from '../components/ui';
import { IconBack, IconCar, IconCopy, IconEdit, IconTrash, IconCheck, IconRoute, IconFlag } from '../components/Icons';
import { BUILT_IN_TESTS } from '../utils/performance';
import { fmtDate, fmtDistance, fmtDuration, fmtSpeed } from '../utils/format';
import { CATEGORY_LABEL, MOD_CATEGORIES, powerToWeight, ASPIRATIONS } from '../utils/vehicleData';
import { modSummary, tyreSize, vehicleSubtitle, vehicleTitle } from '../utils/vehicleSummary';
import type { SpecValue } from '../types';

const SRC_LABEL = { manufacturer: 'Mfr spec', estimate: 'Estimate', measured: 'Measured' } as const;

export default function VehicleDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { vehicle: active, setActive } = useActiveVehicle();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const data = useLiveQuery(async () => {
    if (!id) return null;
    const v = await db.vehicles.get(id);
    if (!v) return null;
    const [mods, trips, runs, defs] = await Promise.all([
      db.modifications.where('vehicleId').equals(id).toArray(),
      db.trips.where('vehicleId').equals(id).toArray(),
      db.runs.where('vehicleId').equals(id).toArray(),
      db.testDefinitions.toArray(),
    ]);
    return { v, mods, trips: trips.filter((t) => t.notes !== '__draft__').sort((a, b) => b.startedAt - a.startedAt), runs: runs.sort((a, b) => b.startedAt - a.startedAt), defs };
  }, [id]);

  if (data === undefined) return <div className="page muted">Loading…</div>;
  if (data === null) return <div className="page"><EmptyState icon={<IconCar />} title="Vehicle not found" action={<Link className="btn" to="/garage">Back to garage</Link>} /></div>;
  const { v, mods, trips, runs, defs } = data;
  const isActive = active?.id === v.id;
  const hp = v.specs.currentHp.value ?? v.specs.factoryHp.value;
  const kg = v.specs.currentWeightKg.value ?? v.specs.factoryWeightKg.value;
  const pw = powerToWeight(hp, kg);
  const tests = [...BUILT_IN_TESTS, ...defs];
  const pbs = tests.map((t) => ({ t, pb: personalBest(runs, v.id, t.id) })).filter((x) => x.pb);
  const totalDist = trips.reduce((s, t) => s + t.distanceM, 0);

  const specRow = (label: string, s: SpecValue, unit: string) => (
    <><dt>{label}</dt><dd>{s.value != null ? <>{s.value} {unit} <span className="chip dim" style={{ marginLeft: 4, padding: '1px 6px' }}>{SRC_LABEL[s.source]}</span></> : <span className="dim">—</span>}</dd></>
  );

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate('/garage')} aria-label="Back"><IconBack /></button>
        <div className="grow" />
        <button className="icon-btn" onClick={() => navigate(`/garage/${v.id}/edit`)} aria-label="Edit"><IconEdit /></button>
        <button className="icon-btn" onClick={async () => { const c = await duplicateVehicle(v.id); if (c) { toast('Vehicle duplicated'); navigate(`/garage/${c.id}`); } }} aria-label="Duplicate"><IconCopy /></button>
        <button className="icon-btn" onClick={() => setConfirmDelete(true)} aria-label="Delete"><IconTrash /></button>
      </div>

      <div className="veh-card">
        <div className="veh-photo" style={{ height: 200 }}>{v.photo ? <img src={v.photo} alt={vehicleTitle(v)} /> : <IconCar />}</div>
        <div className="veh-body">
          <div className="row-between"><div className="veh-name">{vehicleTitle(v)}</div><ConditionChip condition={v.condition} /></div>
          <div className="veh-sub">{vehicleSubtitle(v)}</div>
          {v.condition !== 'stock' && v.modProfile && <div className="red small" style={{ marginTop: 4, fontWeight: 700 }}>{v.modProfile}</div>}
          <div style={{ marginTop: 12 }}>
            {isActive ? <span className="chip red"><IconCheck width={12} height={12} /> Active vehicle — new trips & runs are saved here</span>
              : <button className="btn btn-primary btn-block" onClick={() => { setActive(v.id); toast(`${vehicleTitle(v)} selected`); }}>Select this vehicle</button>}
          </div>
        </div>
      </div>

      <div className="tiles three">
        <Tile label="Trips" value={trips.length} sub={fmtDistance(totalDist, settings.distanceUnit, 1)} />
        <Tile label="Runs" value={runs.length} />
        <Tile label="Power / wt" value={pw ? pw.hpPerTonne.toFixed(0) : '--'} unit={pw ? 'hp/t' : ''} />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-title">Personal bests</div>
          {pbs.length === 0 ? <p className="small muted">No completed runs yet for this vehicle.</p> : (
            <table className="split-table"><tbody>
              {pbs.map(({ t, pb }) => (
                <tr key={t.id} onClick={() => navigate(`/history/run/${pb!.id}`)} style={{ cursor: 'pointer' }}>
                  <td>{t.name}</td><td className="num" style={{ fontWeight: 800 }}>{pb!.result.elapsedS!.toFixed(2)} s</td>
                  <td className="num dim">{pb!.result.trapSpeedKmh != null && t.kind === 'distance' ? fmtSpeed(pb!.result.trapSpeedKmh / 3.6, settings.speedUnit) : fmtDate(pb!.startedAt)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>

        <div className="card">
          <div className="card-title">Engine & drivetrain</div>
          <dl className="kv">
            <dt>Engine</dt><dd>{[v.engineCode, v.engineType].filter(Boolean).join(' · ') || '—'}</dd>
            <dt>Displacement</dt><dd>{v.displacementCc ? `${v.displacementCc} cc` : '—'}</dd>
            <dt>Cylinders</dt><dd>{v.cylinders ?? '—'}</dd>
            <dt>Aspiration</dt><dd>{ASPIRATIONS.find((a) => a.value === v.aspiration)?.label ?? '—'}</dd>
            <dt>Fuel</dt><dd>{v.fuelType || '—'}</dd>
            <dt>Transmission</dt><dd>{v.transmission || '—'}</dd>
            <dt>Drivetrain</dt><dd>{v.drivetrain || '—'}</dd>
            <dt>Body / colour</dt><dd>{[v.bodyType, v.colour].filter(Boolean).join(' · ') || '—'}</dd>
            <dt>Registered</dt><dd>{v.registrationYear ?? '—'}</dd>
          </dl>
        </div>

        <div className="card">
          <div className="card-title">Performance specifications</div>
          <dl className="kv">
            {specRow('Factory power', v.specs.factoryHp, 'hp')}
            {specRow('Current power', v.specs.currentHp, 'hp')}
            {specRow('Factory torque', v.specs.factoryTorqueNm, 'Nm')}
            {specRow('Current torque', v.specs.currentTorqueNm, 'Nm')}
            {specRow('Factory weight', v.specs.factoryWeightKg, 'kg')}
            {specRow('Current weight', v.specs.currentWeightKg, 'kg')}
            {specRow('Octane', v.specs.octane, 'RON')}
            {specRow('Factory 0–100', v.specs.factory0to100, 's')}
            {specRow('Est. modified 0–100', v.specs.estimated0to100, 's')}
            <dt>Power-to-weight</dt><dd>{pw ? `${pw.hpPerTonne.toFixed(0)} hp/t · ${pw.kgPerHp.toFixed(1)} kg/hp` : '—'}</dd>
          </dl>
          <div className="tiny dim" style={{ marginTop: 8 }}>Estimates are user-entered and not verified dyno results.</div>
        </div>

        <div className="card">
          <div className="card-title">Tyres & wheels</div>
          <dl className="kv">
            <dt>Size</dt><dd>{tyreSize(v) ?? '—'}</dd>
            <dt>Tyre</dt><dd>{[v.tyres.tyreBrand, v.tyres.tyreModel].filter(Boolean).join(' ') || '—'}</dd>
            <dt>Compound</dt><dd>{v.tyres.compound || '—'}</dd>
            <dt>Pressure</dt><dd>{v.tyres.pressure || '—'}</dd>
            <dt>Wheels</dt><dd>{[v.tyres.wheelBrand, v.tyres.wheelModel, v.tyres.wheelSize].filter(Boolean).join(' · ') || '—'}</dd>
          </dl>
        </div>

        <div className="card">
          <div className="card-title">Modifications</div>
          {mods.length === 0 ? <p className="small muted">{v.condition === 'stock' ? 'Stock — no modifications recorded.' : 'No individual modifications recorded yet.'}</p> : (
            <div className="col">
              {MOD_CATEGORIES.filter((c) => mods.some((m) => m.category === c.id)).map((c) => (
                <div key={c.id}>
                  <div className="tiny upper dim" style={{ marginBottom: 4 }}>{CATEGORY_LABEL[c.id]}</div>
                  {mods.filter((m) => m.category === c.id).map((m) => (
                    <div key={m.id} className="small" style={{ padding: '4px 0', borderBottom: '1px solid var(--line)' }}>
                      <b>{m.name || m.type}</b>{(m.brand || m.model) && <span className="muted"> — {[m.brand, m.model].filter(Boolean).join(' ')}</span>}
                      {(m.installDate || m.cost != null) && <div className="tiny dim">{[m.installDate && `Installed ${m.installDate}`, m.cost != null && `Cost ${m.cost}`].filter(Boolean).join(' · ')}</div>}
                      {m.description && <div className="tiny dim">{m.description}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="tiny dim" style={{ marginTop: 8 }}>Summary: {modSummary(v, mods) || '—'}</div>
        </div>

        <div className="card">
          <div className="card-title">Recent trips</div>
          {trips.length === 0 ? <p className="small muted">No trips recorded with this vehicle.</p> : (
            <div className="list">
              {trips.slice(0, 5).map((t) => (
                <Link key={t.id} to={`/history/trip/${t.id}`} className="list-item">
                  <IconRoute width={20} height={20} className="red" />
                  <div className="grow"><div className="li-title">{t.name}</div><div className="li-sub">{fmtDate(t.startedAt)} · {fmtDuration(t.durationS)}</div></div>
                  <div className="li-right num">{fmtDistance(t.distanceM, settings.distanceUnit)}</div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">Recent performance runs</div>
          {runs.length === 0 ? <p className="small muted">No performance runs recorded with this vehicle.</p> : (
            <div className="list">
              {runs.slice(0, 6).map((r) => (
                <Link key={r.id} to={`/history/run/${r.id}`} className="list-item">
                  <IconFlag width={20} height={20} className="red" />
                  <div className="grow"><div className="li-title">{r.testName}</div><div className="li-sub">{fmtDate(r.startedAt)} · {r.result.quality.grade}</div></div>
                  <div className="li-right num">{r.result.completed && r.result.elapsedS != null ? `${r.result.elapsedS.toFixed(2)} s` : 'incomplete'}</div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {v.notes && <div className="card"><div className="card-title">Notes</div><p className="small muted" style={{ whiteSpace: 'pre-wrap' }}>{v.notes}</p></div>}

      {confirmDelete && (
        <Modal title="Delete vehicle?" onClose={() => setConfirmDelete(false)}>
          <p className="small muted">This permanently deletes <b>{vehicleTitle(v)}</b>, its modifications, {trips.length} trip(s) and {runs.length} performance run(s) from this device. Export a backup first if you want to keep them.</p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn grow" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button className="btn btn-danger grow" onClick={async () => { await deleteVehicle(v.id); if (isActive) setActive(null); toast('Vehicle deleted'); navigate('/garage'); }}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
