import Dexie, { type EntityTable } from 'dexie';
import type { Modification, PerformanceRun, RunSample, TestDefinition, TrackSession, Trip, TripSample, Vehicle } from '../types';

export interface SettingRow {
  key: string;
  value: unknown;
}

export class HctDatabase extends Dexie {
  vehicles!: EntityTable<Vehicle, 'id'>;
  modifications!: EntityTable<Modification, 'id'>;
  trips!: EntityTable<Trip, 'id'>;
  tripSamples!: EntityTable<TripSample, 'seq'>;
  testDefinitions!: EntityTable<TestDefinition, 'id'>;
  runs!: EntityTable<PerformanceRun, 'id'>;
  runSamples!: EntityTable<RunSample, 'seq'>;
  settings!: EntityTable<SettingRow, 'key'>;
  trackSessions!: EntityTable<TrackSession, 'id'>;

  constructor(name = 'henrys-car-telemetry') {
    super(name);

    // v1: initial schema
    this.version(1).stores({
      vehicles: 'id, nickname, make, createdAt',
      modifications: 'id, vehicleId, category',
      trips: 'id, vehicleId, startedAt',
      tripSamples: '++seq, tripId',
      testDefinitions: 'id, kind',
      runs: 'id, vehicleId, testId, startedAt',
      runSamples: '++seq, runId',
      settings: 'key',
    });

    // v2: compound indexes for vehicle-specific history queries, and backfill of new fields.
    this.version(2)
      .stores({
        trips: 'id, vehicleId, startedAt, [vehicleId+startedAt]',
        tripSamples: '++seq, tripId, [tripId+t]',
        runs: 'id, vehicleId, testId, startedAt, [vehicleId+testId]',
      })
      .upgrade(async (tx) => {
        await tx.table('vehicles').toCollection().modify((v: Partial<Vehicle>) => {
          if (!v.condition) v.condition = 'stock';
          if (v.modProfile == null) v.modProfile = '';
          if (!v.tyres) v.tyres = {};
        });
        await tx.table('trips').toCollection().modify((t: Partial<Trip>) => {
          if (t.gapCount == null) t.gapCount = 0;
          if (t.notes == null) t.notes = '';
        });
      });

    // v3: Track tab sessions (laps + GPS line for lap maps).
    this.version(3).stores({ trackSessions: 'id, startedAt' });
  }
}

export const db = new HctDatabase();

/** Ask the browser to keep our data even under storage pressure (best effort). */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (navigator.storage?.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* ignore */
  }
  return null;
}
