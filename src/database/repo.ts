import { db } from './db';
import type { Modification, PerformanceRun, RunSample, TestDefinition, Trip, TripSample, Vehicle } from '../types';
import { uid } from '../utils/id';
import type { CrewCar } from '../utils/crew';
import { summarizeSession, type SessionSummary } from '../utils/trackRecords';

export function blankVehicle(): Vehicle {
  const now = Date.now();
  const spec = () => ({ value: null, source: 'estimate' as const });
  return {
    id: uid('veh_'),
    nickname: '',
    make: '',
    model: '',
    variant: '',
    year: null,
    registrationYear: null,
    fuelType: '',
    transmission: '',
    drivetrain: '',
    engineType: '',
    engineCode: '',
    displacementCc: null,
    cylinders: null,
    aspiration: '',
    bodyType: '',
    colour: '',
    photo: null,
    condition: 'stock',
    modProfile: '',
    specs: {
      factoryHp: { value: null, source: 'manufacturer' },
      currentHp: spec(),
      factoryTorqueNm: { value: null, source: 'manufacturer' },
      currentTorqueNm: spec(),
      factoryWeightKg: { value: null, source: 'manufacturer' },
      currentWeightKg: spec(),
      octane: spec(),
      factory0to100: { value: null, source: 'manufacturer' },
      estimated0to100: spec(),
    },
    tyres: {},
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Optional, editable example profile. Only the values the user specified are filled in;
 * power, torque and weight are intentionally left blank (not assumed).
 */
export function exampleVehicle(): Vehicle {
  const v = blankVehicle();
  return {
    ...v,
    nickname: 'My Baleno',
    make: 'Maruti Suzuki',
    model: 'Baleno',
    variant: 'Zeta',
    year: 2022,
    fuelType: 'Petrol',
    transmission: '5-speed manual',
    engineType: 'Inline petrol',
    engineCode: 'K12N',
    condition: 'modified',
    modProfile: 'Code6 Stage 2',
    tyres: { width: 195, aspect: 55, rim: 16 },
    notes: 'Example profile — edit or delete any value.',
    isExample: true,
  };
}

export async function saveVehicle(v: Vehicle): Promise<void> {
  await db.vehicles.put({ ...v, updatedAt: Date.now() });
}

export async function duplicateVehicle(id: string): Promise<Vehicle | null> {
  const v = await db.vehicles.get(id);
  if (!v) return null;
  const now = Date.now();
  const copy: Vehicle = { ...v, id: uid('veh_'), nickname: `${v.nickname || v.model} (copy)`, isExample: false, createdAt: now, updatedAt: now };
  const mods = await db.modifications.where('vehicleId').equals(id).toArray();
  await db.transaction('rw', db.vehicles, db.modifications, async () => {
    await db.vehicles.add(copy);
    await db.modifications.bulkAdd(mods.map((m) => ({ ...m, id: uid('mod_'), vehicleId: copy.id, createdAt: now })));
  });
  return copy;
}

/** Delete a vehicle and everything that belongs to it (mods, trips, runs and samples). */
export async function deleteVehicle(id: string): Promise<void> {
  await db.transaction('rw', [db.vehicles, db.modifications, db.trips, db.tripSamples, db.runs, db.runSamples], async () => {
    const tripIds = (await db.trips.where('vehicleId').equals(id).primaryKeys()) as string[];
    const runIds = (await db.runs.where('vehicleId').equals(id).primaryKeys()) as string[];
    if (tripIds.length) await db.tripSamples.where('tripId').anyOf(tripIds).delete();
    if (runIds.length) await db.runSamples.where('runId').anyOf(runIds).delete();
    await db.trips.bulkDelete(tripIds);
    await db.runs.bulkDelete(runIds);
    await db.modifications.where('vehicleId').equals(id).delete();
    await db.vehicles.delete(id);
  });
}

export async function saveModification(m: Modification): Promise<void> {
  await db.modifications.put(m);
}
export async function deleteModification(id: string): Promise<void> {
  await db.modifications.delete(id);
}

export async function saveTrip(trip: Trip, samples: Omit<TripSample, 'tripId'>[]): Promise<void> {
  await db.transaction('rw', db.trips, db.tripSamples, async () => {
    await db.trips.put(trip);
    await db.tripSamples.where('tripId').equals(trip.id).delete();
    await db.tripSamples.bulkAdd(samples.map(({ seq: _seq, ...s }) => ({ ...s, tripId: trip.id })));
  });
}

export async function getTripSamples(tripId: string): Promise<TripSample[]> {
  return db.tripSamples.where('[tripId+t]').between([tripId, -Infinity], [tripId, Infinity]).toArray();
}

export async function deleteTrip(id: string): Promise<void> {
  await db.transaction('rw', db.trips, db.tripSamples, async () => {
    await db.tripSamples.where('tripId').equals(id).delete();
    await db.trips.delete(id);
  });
}

export async function saveRun(run: PerformanceRun, samples: Omit<RunSample, 'runId'>[]): Promise<void> {
  await db.transaction('rw', db.runs, db.runSamples, async () => {
    await db.runs.put(run);
    await db.runSamples.where('runId').equals(run.id).delete();
    await db.runSamples.bulkAdd(samples.map(({ seq: _seq, ...s }) => ({ ...s, runId: run.id })));
  });
}

export async function getRunSamples(runId: string): Promise<RunSample[]> {
  const rows = await db.runSamples.where('runId').equals(runId).toArray();
  return rows.sort((a, b) => a.t - b.t);
}

export async function deleteRun(id: string): Promise<void> {
  await db.transaction('rw', db.runs, db.runSamples, async () => {
    await db.runSamples.where('runId').equals(id).delete();
    await db.runs.delete(id);
  });
}

export async function saveTestDefinition(t: TestDefinition): Promise<void> {
  await db.testDefinitions.put({ ...t, builtIn: false });
}
export async function deleteTestDefinition(id: string): Promise<void> {
  await db.testDefinitions.delete(id);
}

/** Lap times and lengths of every saved track session, read one at a time so GPS lines don't pile up in memory. */
export async function getTrackSummaries(): Promise<SessionSummary[]> {
  const out: SessionSummary[] = [];
  await db.trackSessions.each((s) => { out.push(summarizeSession(s)); });
  return out;
}

export async function renameTrack(sessionIds: string[], name: string): Promise<void> {
  await db.trackSessions.where('id').anyOf(sessionIds).modify({ trackName: name.trim() });
}

/** Says which car saved runs and sessions were driven in. Nothing else about them changes. */
export async function setCar(items: { kind: 'run' | 'track'; id: string }[], car: CrewCar): Promise<void> {
  const ids = (k: 'run' | 'track') => items.filter((x) => x.kind === k).map((x) => x.id);
  await db.transaction('rw', db.runs, db.trackSessions, async () => {
    await db.runs.where('id').anyOf(ids('run')).modify({ car: { ...car } });
    await db.trackSessions.where('id').anyOf(ids('track')).modify({ car: { ...car } });
  });
}

/** Valid completed runs of a test, fastest first. (Pass one car's runs to get that car's bests: see utils/cars.) */
export function bestRuns(runs: PerformanceRun[], testId: string): PerformanceRun[] {
  return runs
    .filter((r) => r.testId === testId && r.result.completed && r.result.elapsedS != null && r.result.quality.grade !== 'invalid')
    .sort((a, b) => a.result.elapsedS! - b.result.elapsedS! || a.startedAt - b.startedAt);
}

/** Best valid completed run for a test. */
export function personalBest(runs: PerformanceRun[], testId: string): PerformanceRun | null {
  return bestRuns(runs, testId)[0] ?? null;
}
