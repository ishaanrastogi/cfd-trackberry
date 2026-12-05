import { cloneElement, isValidElement, useEffect, useId, useState, type ReactElement, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { db } from '../database/db';
import { blankVehicle, exampleVehicle, saveVehicle } from '../database/repo';
import type { ModCategory, Modification, SpecSource, SpecValue, Vehicle, VehicleCondition } from '../types';
import { ASPIRATIONS, BODY_TYPES, DRIVETRAINS, FUEL_TYPES, MAKES, MAKES_MODELS, MOD_CATEGORIES, TRANSMISSIONS, powerToWeight } from '../utils/vehicleData';
import { uid } from '../utils/id';
import { Banner, Modal, toast } from '../components/ui';
import { IconBack, IconCar, IconPlus, IconTrash, IconEdit } from '../components/Icons';
import { useSettings } from '../hooks/settings';

const STEPS = ['Basics', 'Condition', 'Performance', 'Modifications', 'Tyres & Photo'];

export default function VehicleEditorPage() {
  const params = useParams();
  const location = useLocation();
  const id = location.pathname.endsWith('/example') ? 'example' : params.id;
  const navigate = useNavigate();
  const { settings, update } = useSettings();
  const [v, setV] = useState<Vehicle | null>(null);
  const [mods, setMods] = useState<Modification[]>([]);
  const [removedMods, setRemovedMods] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const isNew = !id || id === 'new' || id === 'example';

  useEffect(() => {
    (async () => {
      if (id === 'example') { setV(exampleVehicle()); return; }
      if (!id || id === 'new') { setV(blankVehicle()); return; }
      const existing = await db.vehicles.get(id);
      if (!existing) { navigate('/garage'); return; }
      setV(existing);
      setMods(await db.modifications.where('vehicleId').equals(id).toArray());
    })();
  }, [id, navigate]);

  if (!v) return <div className="page"><div className="muted">Loading…</div></div>;
  const set = <K extends keyof Vehicle>(k: K, val: Vehicle[K]) => setV({ ...v, [k]: val });
  const setSpec = (k: keyof Vehicle['specs'], val: SpecValue) => setV({ ...v, specs: { ...v.specs, [k]: val } });
  const canNext = step !== 0 || (v.make.trim() && v.model.trim());

  const onSave = async () => {
    if (!v.make.trim() || !v.model.trim()) { setStep(0); toast('Make and model are required'); return; }
    const finalV = { ...v, nickname: v.nickname.trim() || `${v.make} ${v.model}`.trim() };
    await db.transaction('rw', db.vehicles, db.modifications, async () => {
      await saveVehicle(finalV);
      if (removedMods.length) await db.modifications.bulkDelete(removedMods);
      await db.modifications.bulkPut(mods.map((m) => ({ ...m, vehicleId: finalV.id })));
    });
    if (!settings.activeVehicleId || isNew) update({ activeVehicleId: finalV.id });
    toast(isNew ? 'Vehicle added to garage' : 'Vehicle updated');
    navigate(`/garage/${finalV.id}`);
  };

  return (
    <div className="page">
      <div className="row">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <div className="grow">
          <h1 className="page-title">{isNew ? 'Add vehicle' : 'Edit vehicle'}</h1>
          <div className="page-sub">Step {step + 1} of {STEPS.length} · {STEPS[step]}</div>
        </div>
      </div>
      <div className="wizard-steps" aria-hidden>{STEPS.map((s, i) => <div key={s} className={i <= step ? 'on' : ''} />)}</div>
      {v.isExample && <Banner kind="info">This is an editable example profile. Only the details you provided are filled in — power, torque and weight are left blank until you confirm them.</Banner>}

      {step === 0 && <BasicsStep v={v} set={set} />}
      {step === 1 && <ConditionStep v={v} set={set} />}
      {step === 2 && <SpecsStep v={v} setSpec={setSpec} set={set} />}
      {step === 3 && <ModsStep v={v} mods={mods} setMods={setMods} onRemove={(mid) => setRemovedMods((r) => [...r, mid])} />}
      {step === 4 && <TyresPhotoStep v={v} set={set} />}

      <div className="row" style={{ position: 'sticky', bottom: 'calc(var(--nav-h) + var(--safe-b) + 8px)', zIndex: 5, background: 'var(--bg)', paddingTop: 8 }}>
        {step > 0 && <button className="btn grow" onClick={() => setStep(step - 1)}>Back</button>}
        {step < STEPS.length - 1 && <button className="btn btn-primary grow" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>}
        {(step === STEPS.length - 1 || !isNew) && <button className={`btn grow ${step === STEPS.length - 1 ? 'btn-primary' : ''}`} onClick={onSave}>Save vehicle</button>}
      </div>
    </div>
  );
}

type Setter = <K extends keyof Vehicle>(k: K, val: Vehicle[K]) => void;

function Field({ label, children, full, help }: { label: string; children: ReactNode; full?: boolean; help?: string }) {
  const auto = useId();
  // Associate the label with its control for accessibility (and reliable automated tests).
  let id: string | undefined;
  let child = children;
  if (isValidElement(children)) {
    const el = children as ReactElement<{ id?: string }>;
    if (el.type === 'input' || el.type === 'select' || el.type === 'textarea') {
      id = el.props.id ?? auto;
      child = cloneElement(el, { id });
    } else id = el.props.id;
  }
  return <div className={`field ${full ? 'full' : ''}`}><label htmlFor={id}>{label}</label>{child}{help && <div className="help">{help}</div>}</div>;
}

const numOrNull = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

function Suggest({ value, onChange, options, placeholder, id }: { value: string; onChange: (v: string) => void; options: string[]; placeholder?: string; id: string }) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const matches = options.filter((o) => !q || o.toLowerCase().includes(q)).slice(0, 30);
  return (
    <div className="suggest">
      <input id={id} className="input" value={value} placeholder={placeholder} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open && matches.length > 0 && !(matches.length === 1 && matches[0] === value) && (
        <div className="suggest-list" role="listbox">
          {matches.map((m) => <button type="button" key={m} onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(m); setOpen(false); }}>{m}</button>)}
        </div>
      )}
    </div>
  );
}

function Select({ value, onChange, options, id }: { value: string; onChange: (v: string) => void; options: string[]; id: string }) {
  const custom = value && !options.includes(value);
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not set</option>
      {custom && <option value={value}>{value}</option>}
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function BasicsStep({ v, set }: { v: Vehicle; set: Setter }) {
  const models = MAKES_MODELS[v.make] ?? [];
  return (
    <div className="card form-grid">
      <Field label="Vehicle nickname" full><input className="input" value={v.nickname} onChange={(e) => set('nickname', e.target.value)} placeholder="e.g. Red Rocket" /></Field>
      <Field label="Make *" help="Search or type any manufacturer"><Suggest id="make" value={v.make} onChange={(x) => set('make', x)} options={MAKES} placeholder="Manufacturer" /></Field>
      <Field label="Model *"><Suggest id="model" value={v.model} onChange={(x) => set('model', x)} options={models} placeholder="Model" /></Field>
      <Field label="Variant / trim"><input className="input" value={v.variant} onChange={(e) => set('variant', e.target.value)} /></Field>
      <Field label="Body type"><Select id="body" value={v.bodyType} onChange={(x) => set('bodyType', x)} options={BODY_TYPES} /></Field>
      <Field label="Manufacturing year"><input className="input" inputMode="numeric" value={v.year ?? ''} onChange={(e) => set('year', numOrNull(e.target.value))} /></Field>
      <Field label="Registration year"><input className="input" inputMode="numeric" value={v.registrationYear ?? ''} onChange={(e) => set('registrationYear', numOrNull(e.target.value))} /></Field>
      <Field label="Fuel type"><Select id="fuel" value={v.fuelType} onChange={(x) => set('fuelType', x)} options={FUEL_TYPES} /></Field>
      <Field label="Transmission"><Select id="trans" value={v.transmission} onChange={(x) => set('transmission', x)} options={TRANSMISSIONS} /></Field>
      <Field label="Drivetrain"><Select id="drive" value={v.drivetrain} onChange={(x) => set('drivetrain', x)} options={DRIVETRAINS} /></Field>
      <Field label="Aspiration">
        <select className="select" value={v.aspiration} onChange={(e) => set('aspiration', e.target.value as Vehicle['aspiration'])}>
          {ASPIRATIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>
      </Field>
      <Field label="Engine type"><input className="input" value={v.engineType} onChange={(e) => set('engineType', e.target.value)} placeholder="e.g. Inline-4 petrol" /></Field>
      <Field label="Engine code"><input className="input" value={v.engineCode} onChange={(e) => set('engineCode', e.target.value)} placeholder="e.g. K12N" /></Field>
      <Field label="Displacement (cc)"><input className="input" inputMode="numeric" value={v.displacementCc ?? ''} onChange={(e) => set('displacementCc', numOrNull(e.target.value))} /></Field>
      <Field label="Cylinders"><input className="input" inputMode="numeric" value={v.cylinders ?? ''} onChange={(e) => set('cylinders', numOrNull(e.target.value))} /></Field>
      <Field label="Colour" full><input className="input" value={v.colour} onChange={(e) => set('colour', e.target.value)} /></Field>
    </div>
  );
}

const CONDITIONS: { id: VehicleCondition; t: string; d: string }[] = [
  { id: 'stock', t: 'STOCK', d: 'Factory specification. Modification details stay optional.' },
  { id: 'modified', t: 'MODIFIED', d: 'Performance modifications installed. Configure them in detail.' },
  { id: 'oem_plus', t: 'OEM+ / PARTIALLY MODIFIED', d: 'Selected upgrades without assuming an engine tune.' },
];

function ConditionStep({ v, set }: { v: Vehicle; set: Setter }) {
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="card-title" style={{ margin: 0 }}>Is this vehicle stock or modified?</div>
      {CONDITIONS.map((c) => (
        <button type="button" key={c.id} className={`cond-option ${v.condition === c.id ? 'on' : ''}`} onClick={() => set('condition', c.id)} aria-pressed={v.condition === c.id}>
          <div className="t">{c.t}</div><div className="d">{c.d}</div>
        </button>
      ))}
      {v.condition !== 'stock' && (
        <div className="card field">
          <label htmlFor="modprofile">Modification profile (optional)</label>
          <input id="modprofile" className="input" value={v.modProfile} onChange={(e) => set('modProfile', e.target.value)} placeholder="e.g. Code6 Stage 2" />
          <div className="help">A short label shown on result cards. Add individual parts in the Modifications step.</div>
        </div>
      )}
      <div className="tiny dim">You can change the condition at any time.</div>
    </div>
  );
}

function SpecInput({ label, unit, spec, onChange }: { label: string; unit: string; spec: SpecValue; onChange: (s: SpecValue) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="row">
        <input className="input grow" inputMode="decimal" value={spec.value ?? ''} placeholder={unit} onChange={(e) => onChange({ ...spec, value: numOrNull(e.target.value) })} />
        <select className="select" style={{ width: 128 }} value={spec.source} onChange={(e) => onChange({ ...spec, source: e.target.value as SpecSource })} aria-label={`${label} source`}>
          <option value="manufacturer">Manufacturer</option>
          <option value="estimate">Estimate</option>
          <option value="measured">Measured</option>
        </select>
      </div>
    </div>
  );
}

function SpecsStep({ v, setSpec, set }: { v: Vehicle; setSpec: (k: keyof Vehicle['specs'], s: SpecValue) => void; set: Setter }) {
  const s = v.specs;
  const hp = s.currentHp.value ?? s.factoryHp.value;
  const kg = s.currentWeightKg.value ?? s.factoryWeightKg.value;
  const pw = powerToWeight(hp, kg);
  return (
    <div className="col" style={{ gap: 10 }}>
      <Banner kind="info">Tag each value as a manufacturer specification, your estimate, or independently measured (e.g. dyno). Estimates are never shown as verified results.</Banner>
      <div className="card form-grid">
        <SpecInput label="Factory power" unit="hp" spec={s.factoryHp} onChange={(x) => setSpec('factoryHp', x)} />
        <SpecInput label="Current power" unit="hp" spec={s.currentHp} onChange={(x) => setSpec('currentHp', x)} />
        <SpecInput label="Factory torque" unit="Nm" spec={s.factoryTorqueNm} onChange={(x) => setSpec('factoryTorqueNm', x)} />
        <SpecInput label="Current torque" unit="Nm" spec={s.currentTorqueNm} onChange={(x) => setSpec('currentTorqueNm', x)} />
        <SpecInput label="Factory kerb weight" unit="kg" spec={s.factoryWeightKg} onChange={(x) => setSpec('factoryWeightKg', x)} />
        <SpecInput label="Current weight" unit="kg" spec={s.currentWeightKg} onChange={(x) => setSpec('currentWeightKg', x)} />
        <SpecInput label="Fuel octane (RON)" unit="RON" spec={s.octane} onChange={(x) => setSpec('octane', x)} />
        <SpecInput label="Factory 0–100 km/h" unit="s" spec={s.factory0to100} onChange={(x) => setSpec('factory0to100', x)} />
        <SpecInput label="Estimated modified 0–100" unit="s" spec={s.estimated0to100} onChange={(x) => setSpec('estimated0to100', x)} />
        <div className="field">
          <label>Displacement / fuel</label>
          <div className="input" style={{ display: 'flex', alignItems: 'center' }}>{v.displacementCc ? `${v.displacementCc} cc` : '—'} · {v.fuelType || '—'}</div>
        </div>
      </div>
      <div className="card">
        <div className="card-title">Power-to-weight</div>
        {pw ? (
          <div className="row-between"><div className="num" style={{ fontSize: 26, fontWeight: 800 }}>{pw.hpPerTonne.toFixed(0)} <small className="muted">hp/tonne</small></div><div className="muted num">{pw.kgPerHp.toFixed(1)} kg/hp</div></div>
        ) : <div className="small muted">Enter power and weight to calculate.</div>}
        {pw && (s.currentHp.source === 'estimate' || s.currentWeightKg.source === 'estimate') && <div className="tiny dim" style={{ marginTop: 6 }}>Based on estimated values.</div>}
      </div>
      <div className="card field"><label>Notes</label><textarea className="textarea" value={v.notes} onChange={(e) => set('notes', e.target.value)} /></div>
    </div>
  );
}

function ModsStep({ v, mods, setMods, onRemove }: { v: Vehicle; mods: Modification[]; setMods: (m: Modification[]) => void; onRemove: (id: string) => void }) {
  const [editing, setEditing] = useState<Modification | null>(null);
  const newMod = (category: ModCategory, type: string): Modification => ({ id: uid('mod_'), vehicleId: v.id, category, type, name: type === 'Other' ? '' : type, brand: '', model: '', installDate: '', cost: null, description: '', notes: '', createdAt: Date.now() });
  return (
    <div className="col" style={{ gap: 10 }}>
      {v.condition === 'stock' && <Banner kind="info">Marked as STOCK — modifications are optional. Nothing is added automatically.</Banner>}
      {v.condition === 'oem_plus' && <Banner kind="info">OEM+ — add only the parts you have. No engine tune is assumed.</Banner>}
      {MOD_CATEGORIES.map((cat) => {
        const list = mods.filter((m) => m.category === cat.id);
        return (
          <div className="card" key={cat.id}>
            <div className="row-between"><div className="card-title" style={{ margin: 0 }}>{cat.label}</div><span className="chip dim">{list.length}</span></div>
            <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
              {cat.types.map((t) => (
                <button type="button" key={t} className="chip chip-select" onClick={() => setEditing(newMod(cat.id, t))}><IconPlus width={12} height={12} />{t}</button>
              ))}
            </div>
            {list.length > 0 && (
              <div className="list" style={{ marginTop: 10 }}>
                {list.map((m) => (
                  <div key={m.id} className="list-item" style={{ cursor: 'default' }}>
                    <div className="grow">
                      <div className="li-title">{m.name || m.type}</div>
                      <div className="li-sub">{[m.brand, m.model, m.installDate, m.cost != null ? `Cost ${m.cost}` : ''].filter(Boolean).join(' · ') || m.type}</div>
                    </div>
                    <button className="icon-btn" onClick={() => setEditing(m)} aria-label="Edit modification"><IconEdit /></button>
                    <button className="icon-btn" onClick={() => { setMods(mods.filter((x) => x.id !== m.id)); onRemove(m.id); }} aria-label="Remove modification"><IconTrash /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {editing && (
        <Modal title={`${editing.type} · details`} onClose={() => setEditing(null)}>
          <ModForm mod={editing} onCancel={() => setEditing(null)} onSave={(m) => {
            const exists = mods.some((x) => x.id === m.id);
            setMods(exists ? mods.map((x) => (x.id === m.id ? m : x)) : [...mods, m]);
            setEditing(null);
          }} />
        </Modal>
      )}
    </div>
  );
}

function ModForm({ mod, onSave, onCancel }: { mod: Modification; onSave: (m: Modification) => void; onCancel: () => void }) {
  const [m, setM] = useState(mod);
  const s = <K extends keyof Modification>(k: K, val: Modification[K]) => setM({ ...m, [k]: val });
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="form-grid">
        <Field label="Modification name" full><input className="input" value={m.name} onChange={(e) => s('name', e.target.value)} placeholder={m.type} /></Field>
        <Field label="Brand"><input className="input" value={m.brand} onChange={(e) => s('brand', e.target.value)} /></Field>
        <Field label="Model / part"><input className="input" value={m.model} onChange={(e) => s('model', e.target.value)} /></Field>
        <Field label="Installation date"><input className="input" type="date" value={m.installDate} onChange={(e) => s('installDate', e.target.value)} /></Field>
        <Field label="Cost"><input className="input" inputMode="decimal" value={m.cost ?? ''} onChange={(e) => s('cost', numOrNull(e.target.value))} /></Field>
        <Field label="Description" full><input className="input" value={m.description} onChange={(e) => s('description', e.target.value)} /></Field>
        <Field label="Notes" full><textarea className="textarea" value={m.notes} onChange={(e) => s('notes', e.target.value)} /></Field>
      </div>
      <div className="row"><button className="btn grow" onClick={onCancel}>Cancel</button><button className="btn btn-primary grow" onClick={() => onSave({ ...m, name: m.name.trim() || m.type })}>Save</button></div>
    </div>
  );
}

async function resizeImage(file: File, max = 900): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function TyresPhotoStep({ v, set }: { v: Vehicle; set: Setter }) {
  const t = v.tyres;
  const setT = (patch: Partial<Vehicle['tyres']>) => set('tyres', { ...t, ...patch });
  const size = t.width && t.aspect && t.rim ? `${t.width}/${t.aspect} R${t.rim}` : null;
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="card form-grid">
        <div className="card-title full" style={{ margin: 0 }}>Tyres & wheels {size && <span className="chip" style={{ marginLeft: 6 }}>{size}</span>}</div>
        <Field label="Tyre width (mm)"><input className="input" inputMode="numeric" value={t.width ?? ''} onChange={(e) => setT({ width: numOrNull(e.target.value) })} /></Field>
        <Field label="Aspect ratio"><input className="input" inputMode="numeric" value={t.aspect ?? ''} onChange={(e) => setT({ aspect: numOrNull(e.target.value) })} /></Field>
        <Field label="Rim diameter (in)"><input className="input" inputMode="numeric" value={t.rim ?? ''} onChange={(e) => setT({ rim: numOrNull(e.target.value) })} /></Field>
        <Field label="Tyre pressure"><input className="input" value={t.pressure ?? ''} onChange={(e) => setT({ pressure: e.target.value })} placeholder="e.g. 33 psi" /></Field>
        <Field label="Tyre manufacturer"><input className="input" value={t.tyreBrand ?? ''} onChange={(e) => setT({ tyreBrand: e.target.value })} /></Field>
        <Field label="Tyre model"><input className="input" value={t.tyreModel ?? ''} onChange={(e) => setT({ tyreModel: e.target.value })} /></Field>
        <Field label="Compound / category" full>
          <select className="select" value={t.compound ?? ''} onChange={(e) => setT({ compound: e.target.value })}>
            {['', 'Touring / all-season', 'Summer performance', 'Ultra-high performance', 'Semi-slick / track', 'Drag radial', 'Winter', 'Other'].map((o) => <option key={o} value={o}>{o || 'Not set'}</option>)}
          </select>
        </Field>
        <Field label="Wheel manufacturer"><input className="input" value={t.wheelBrand ?? ''} onChange={(e) => setT({ wheelBrand: e.target.value })} /></Field>
        <Field label="Wheel model"><input className="input" value={t.wheelModel ?? ''} onChange={(e) => setT({ wheelModel: e.target.value })} /></Field>
        <Field label="Wheel size" full><input className="input" value={t.wheelSize ?? ''} onChange={(e) => setT({ wheelSize: e.target.value })} placeholder='e.g. 16x6.5" ET40' /></Field>
      </div>
      <div className="card">
        <div className="card-title">Vehicle photo</div>
        <div className="veh-photo" style={{ borderRadius: 12, overflow: 'hidden' }}>{v.photo ? <img src={v.photo} alt="Vehicle" /> : <IconCar />}</div>
        <div className="row" style={{ marginTop: 10 }}>
          <label className="btn grow" style={{ cursor: 'pointer' }}>
            {v.photo ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) set('photo', await resizeImage(f)); }} />
          </label>
          {v.photo && <button className="btn btn-danger" onClick={() => set('photo', null)}>Remove</button>}
        </div>
        <div className="tiny dim" style={{ marginTop: 6 }}>Stored only on this device (resized).</div>
      </div>
    </div>
  );
}
