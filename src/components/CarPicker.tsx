import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { getTrackSummaries, setCar } from '../database/repo';
import { buildLabel, carName, type CrewCar } from '../utils/crew';
import { carBuildKey, carWithBuild, needsCar } from '../utils/cars';
import { fmtDate } from '../utils/format';
import { fmtLapTime } from '../utils/laps';
import { IconCar, IconChevron } from './Icons';
import { Modal, toast } from './ui';

/** Asked before every test and track session when more than one car is saved. */
export function CarPicker({ cars, onPick, onClose, note }: { cars: CrewCar[]; onPick: (c: CrewCar) => void; onClose: () => void; note?: string }) {
  return (
    <Modal title="Which car are you driving?" onClose={onClose}>
      <div className="car-picks">
        {cars.map((c) => (
          <button key={c.id} className="car-pick" onClick={() => onPick(c)}>
            <IconCar /><span className="grow"><b>{carName(c)}</b><small>{buildLabel(c.build)}</small></span><IconChevron width={18} height={18} />
          </button>
        ))}
      </div>
      {note && <p className="small muted" style={{ margin: '12px 0 0' }}>{note}</p>}
    </Modal>
  );
}

/** The car of one saved run or session, and a way to correct it. Hidden when there is nothing to choose from. */
export function CarField({ car, cars, onChange }: { car: CrewCar | undefined; cars: CrewCar[]; onChange: (c: CrewCar) => Promise<unknown> }) {
  const shown = car ?? (cars.length === 1 ? cars[0] : undefined);
  if (!cars.length) return car ? <div className="car-field"><IconCar /><b className="grow">{carWithBuild(car)}</b></div> : null;
  const key = shown ? carBuildKey(shown) : '';
  const old = shown && !cars.some((c) => carBuildKey(c) === key) ? shown : null;
  return (
    <div className="car-field"><IconCar />
      <select className="select grow" aria-label="Car" value={key} onChange={(e) => { const c = cars.find((x) => carBuildKey(x) === e.target.value); if (c) void onChange(c).then(() => toast('Car saved')); }}>
        {!shown && <option value="" disabled>Choose the car…</option>}
        {old && <option value={key}>{carWithBuild(old)}</option>}
        {cars.map((c) => <option key={c.id} value={carBuildKey(c)}>{carWithBuild(c)}</option>)}
      </select></div>
  );
}

interface Unknown { kind: 'run' | 'track'; id: string; at: number; name: string; time: string }

/** Runs and sessions saved before the app asked for a car. Nothing is guessed: the driver says which car it was. */
export function RunsWithoutCar({ cars }: { cars: CrewCar[] }) {
  const items = useLiveQuery(async (): Promise<Unknown[]> => {
    if (cars.length < 2) return [];
    const runs = (await db.runs.toArray()).filter((r) => needsCar(r, cars) && r.result.completed && r.result.elapsedS != null)
      .map((r) => ({ kind: 'run' as const, id: r.id, at: r.startedAt, name: r.testName, time: `${r.result.elapsedS!.toFixed(2)} s` }));
    const sessions = (await getTrackSummaries()).filter((s) => needsCar(s, cars) && s.laps.length)
      .map((s) => ({ kind: 'track' as const, id: s.id, at: s.startedAt, name: s.trackName || 'Track session', time: fmtLapTime(Math.min(...s.laps.map((l) => l.timeS))) }));
    return [...runs, ...sessions].sort((a, b) => b.at - a.at);
  }, [cars]);
  const [busy, setBusy] = useState(false);
  if (!items?.length) return null;
  const save = async (list: Unknown[], id: string) => {
    const car = cars.find((c) => c.id === id);
    if (!car) return;
    setBusy(true);
    try { await setCar(list, car); toast(list.length === 1 ? 'Car saved' : `${list.length} saved as ${carName(car)}`); } finally { setBusy(false); }
  };
  const options = cars.map((c) => <option key={c.id} value={c.id}>{carWithBuild(c)}</option>);
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="card-title" style={{ margin: 0 }}>Which car were these in?</div>
      <p className="small muted" style={{ margin: 0 }}>These were saved before the app asked for your car. Choose it to count them in that car's personal bests and to share them.</p>
      {items.length > 1 && <select className="select" aria-label="Car for all of these" value="" disabled={busy} onChange={(e) => void save(items, e.target.value)}><option value="" disabled>Same car for all {items.length}…</option>{options}</select>}
      <div className="no-car-list">
        {items.map((x) => (
          <div key={x.id} className="share-row">
            <div className="grow"><b>{x.name}</b><div className="small num">{x.time} <span className="dim">· {fmtDate(x.at)}</span></div></div>
            <select className="select" aria-label={`Car for ${x.name}, ${x.time}`} value="" disabled={busy} onChange={(e) => void save([x], e.target.value)}><option value="" disabled>Car…</option>{options}</select>
          </div>
        ))}
      </div>
    </div>
  );
}
