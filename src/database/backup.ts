import { db } from './db';
import type { AppSettings, Modification, PerformanceRun, RunSample, TestDefinition, TrackSession, Trip, TripSample, Vehicle } from '../types';
import type { SettingRow } from './db';

export const BACKUP_FORMAT = 'henrys-car-telemetry-backup';
export const BACKUP_VERSION = 1;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  app: "CFD TRACKBERRY";
  exportedAt: string;
  data: {
    vehicles: Vehicle[];
    modifications: Modification[];
    trips: Trip[];
    tripSamples: TripSample[];
    testDefinitions: TestDefinition[];
    runs: PerformanceRun[];
    runSamples: RunSample[];
    settings: SettingRow[];
    trackSessions?: TrackSession[];
  };
}

/** API keys are like passwords, and backup files get sent around. The phone keeps its own copy. */
const SECRET_SETTINGS = ['groqKey', 'tomtomKey', 'hereKey', 'maptilerKey'];

export function withoutSecrets(rows: SettingRow[]): SettingRow[] {
  return rows.map((r) => {
    if (r.key !== 'app' || !r.value || typeof r.value !== 'object') return r;
    return { ...r, value: Object.fromEntries(Object.entries(r.value).filter(([k]) => !SECRET_SETTINGS.includes(k))) };
  });
}

/**
 * Settings from a backup file, keeping only known ones of the right type, so a damaged or tampered file can't
 * break the app. Never takes a traffic proxy from a file: it would send where you are to whoever wrote it.
 */
export function safeSettings(value: unknown, defaults: AppSettings): Partial<AppSettings> {
  if (!value || typeof value !== 'object') return {};
  const known = defaults as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => {
    if (!Object.hasOwn(known, k) || k === 'trafficProxyUrl') return false;
    const d = known[k];
    if (Array.isArray(d)) return Array.isArray(v) && v.every((x) => typeof x === 'number');
    if (d === null) return v === null || typeof v === 'object' || typeof v === 'string';
    return typeof v === typeof d;
  })) as Partial<AppSettings>;
}

export async function createBackup(): Promise<BackupFile> {
  const strip = <T extends { seq?: number }>(rows: T[]) => rows.map(({ seq: _s, ...r }) => r as T);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: "CFD TRACKBERRY",
    exportedAt: new Date().toISOString(),
    data: {
      vehicles: await db.vehicles.toArray(),
      modifications: await db.modifications.toArray(),
      trips: await db.trips.toArray(),
      tripSamples: strip(await db.tripSamples.toArray()),
      testDefinitions: await db.testDefinitions.toArray(),
      runs: await db.runs.toArray(),
      runSamples: strip(await db.runSamples.toArray()),
      settings: withoutSecrets(await db.settings.toArray()),
      trackSessions: await db.trackSessions.toArray(),
    },
  };
}

export function validateBackup(obj: unknown): BackupFile {
  const b = obj as BackupFile;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) throw new Error("This file is not a CFD TRACKBERRY backup.");
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) throw new Error('Backup was created by a newer version of the app.');
  const d = b.data;
  const arrays = ['vehicles', 'modifications', 'trips', 'tripSamples', 'testDefinitions', 'runs', 'runSamples', 'settings'] as const;
  for (const k of arrays) if (!Array.isArray(d?.[k])) throw new Error(`Backup is missing "${k}".`);
  for (const v of d.vehicles) if (typeof v.id !== 'string') throw new Error('Backup contains an invalid vehicle record.');
  return b;
}

/**
 * Restore a backup. mode "replace" wipes existing data first; "merge" upserts by id
 * (samples for restored trips/runs are replaced).
 */
export async function restoreBackup(raw: unknown, mode: 'replace' | 'merge' = 'merge'): Promise<{ vehicles: number; trips: number; runs: number }> {
  const b = validateBackup(raw);
  const d = b.data;
  const tables = [db.vehicles, db.modifications, db.trips, db.tripSamples, db.testDefinitions, db.runs, db.runSamples, db.settings, db.trackSessions];
  await db.transaction('rw', tables, async () => {
    if (mode === 'replace') {
      for (const t of tables) await t.clear();
    } else {
      const tripIds = d.trips.map((t) => t.id);
      const runIds = d.runs.map((r) => r.id);
      if (tripIds.length) await db.tripSamples.where('tripId').anyOf(tripIds).delete();
      if (runIds.length) await db.runSamples.where('runId').anyOf(runIds).delete();
    }
    await db.vehicles.bulkPut(d.vehicles);
    await db.modifications.bulkPut(d.modifications);
    await db.trips.bulkPut(d.trips);
    await db.tripSamples.bulkAdd(d.tripSamples.map(({ seq: _s, ...r }) => r as TripSample));
    await db.testDefinitions.bulkPut(d.testDefinitions);
    await db.runs.bulkPut(d.runs);
    await db.runSamples.bulkAdd(d.runSamples.map(({ seq: _s, ...r }) => r as RunSample));
    await db.settings.bulkPut(d.settings);
    if (Array.isArray(d.trackSessions)) await db.trackSessions.bulkPut(d.trackSessions);
  });
  return { vehicles: d.vehicles.length, trips: d.trips.length, runs: d.runs.length };
}

export async function deleteAllData(): Promise<void> {
  const tables = [db.vehicles, db.modifications, db.trips, db.tripSamples, db.testDefinitions, db.runs, db.runSamples, db.settings, db.trackSessions];
  await db.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear();
  });
}
