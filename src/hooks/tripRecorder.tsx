import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GpsSample, Trip, TripSample } from '../types';
import { useGps } from './gps';
import { useSettings } from './settings';
import { db } from '../database/db';
import { deleteTrip, saveTrip } from '../database/repo';
import { uid } from '../utils/id';
import { bboxOf } from '../utils/geo';

export type RecorderState = 'idle' | 'recording' | 'paused' | 'finished';

interface TripStats {
  distanceM: number;
  durationS: number;
  maxSpeed: number;
  avgSpeed: number;
  sampleCount: number;
  gapCount: number;
}

interface RecorderCtx {
  state: RecorderState;
  tripId: string | null;
  startedAt: number | null;
  stats: TripStats;
  route: [number, number][][]; // segments of [lon,lat]
  start: () => void;
  pause: () => void;
  resume: () => void;
  finish: () => void;
  save: (name?: string) => Promise<string | null>;
  discard: () => Promise<void>;
}

const RecorderContext = createContext<RecorderCtx | null>(null);
const EMPTY: TripStats = { distanceM: 0, durationS: 0, maxSpeed: 0, avgSpeed: 0, sampleCount: 0, gapCount: 0 };
const AUTOSAVE_MS = 20000;

export function TripRecorderProvider({ children }: { children: ReactNode }) {
  const { subscribe, start: gpsStart, resetProcessor } = useGps();
  const { settings } = useSettings();
  const [state, setState] = useState<RecorderState>('idle');
  const [tripId, setTripId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [stats, setStats] = useState<TripStats>(EMPTY);
  const [route, setRoute] = useState<[number, number][][]>([]);

  const samples = useRef<TripSample[]>([]);
  const segment = useRef(0);
  const cum = useRef(0);
  const maxSpeed = useRef(0);
  const gapCount = useRef(0);
  const activeMs = useRef(0);
  const resumedAt = useRef<number | null>(null);
  const stateRef = useRef<RecorderState>('idle');
  const vehicleRef = useRef<string | null>(settings.activeVehicleId);
  const newSegmentPending = useRef(false);
  stateRef.current = state;

  const durationS = useCallback(() => (activeMs.current + (resumedAt.current ? Date.now() - resumedAt.current : 0)) / 1000, []);

  const refreshStats = useCallback(() => {
    const d = durationS();
    setStats({
      distanceM: cum.current,
      durationS: d,
      maxSpeed: maxSpeed.current,
      avgSpeed: d > 0 ? cum.current / d : 0,
      sampleCount: samples.current.length,
      gapCount: gapCount.current,
    });
  }, [durationS]);

  // Consume GPS samples while recording.
  useEffect(() => {
    return subscribe((s: GpsSample) => {
      if (stateRef.current !== 'recording' || !tripId) return;
      let segDist = s.segmentDistance;
      if (newSegmentPending.current) {
        // First sample after a resume: do not bridge distance across the pause.
        segDist = 0;
        newSegmentPending.current = false;
        if (samples.current.length) segment.current++;
      } else if (s.afterGap && samples.current.length) {
        segment.current++;
        gapCount.current++;
      }
      cum.current += segDist;
      if (s.speed > maxSpeed.current) maxSpeed.current = s.speed;
      const ts: TripSample = { ...s, segmentDistance: segDist, tripId, cumDistance: cum.current, segment: segment.current };
      samples.current.push(ts);
      setRoute((r) => {
        const out = r.slice();
        while (out.length <= segment.current) out.push([]);
        out[segment.current] = [...out[segment.current], [s.lon, s.lat]];
        return out;
      });
      refreshStats();
    });
  }, [subscribe, tripId, refreshStats]);

  // Duration ticker.
  useEffect(() => {
    if (state !== 'recording') return;
    const id = window.setInterval(refreshStats, 1000);
    return () => window.clearInterval(id);
  }, [state, refreshStats]);

  const buildTrip = useCallback((id: string, name: string): Trip => {
    const d = durationS();
    const first = samples.current[0];
    const last = samples.current[samples.current.length - 1];
    return {
      id,
      vehicleId: vehicleRef.current,
      name,
      startedAt: startedAt ?? first?.t ?? Date.now(),
      endedAt: last?.t ?? Date.now(),
      durationS: d,
      distanceM: cum.current,
      maxSpeed: maxSpeed.current,
      avgSpeed: d > 0 ? cum.current / d : 0,
      sampleCount: samples.current.length,
      gapCount: gapCount.current,
      bbox: bboxOf(samples.current),
      notes: '',
    };
  }, [durationS, startedAt]);

  // Periodic crash-safety autosave as a draft trip.
  useEffect(() => {
    if (state !== 'recording' && state !== 'paused') return;
    const id = window.setInterval(() => {
      if (!tripId || !samples.current.length) return;
      const t = buildTrip(tripId, 'Unsaved recording (auto-saved)');
      void saveTrip({ ...t, notes: '__draft__' }, samples.current);
    }, AUTOSAVE_MS);
    return () => window.clearInterval(id);
  }, [state, tripId, buildTrip]);

  const start = useCallback(() => {
    gpsStart();
    resetProcessor();
    samples.current = [];
    segment.current = 0;
    cum.current = 0;
    maxSpeed.current = 0;
    gapCount.current = 0;
    activeMs.current = 0;
    resumedAt.current = Date.now();
    newSegmentPending.current = true;
    vehicleRef.current = settings.activeVehicleId;
    setTripId(uid('trip_'));
    setStartedAt(Date.now());
    setRoute([]);
    setStats(EMPTY);
    setState('recording');
  }, [gpsStart, resetProcessor, settings.activeVehicleId]);

  const pause = useCallback(() => {
    if (stateRef.current !== 'recording') return;
    if (resumedAt.current) activeMs.current += Date.now() - resumedAt.current;
    resumedAt.current = null;
    setState('paused');
    refreshStats();
  }, [refreshStats]);

  const resume = useCallback(() => {
    if (stateRef.current !== 'paused') return;
    resetProcessor();
    newSegmentPending.current = true;
    resumedAt.current = Date.now();
    setState('recording');
  }, [resetProcessor]);

  const finish = useCallback(() => {
    if (resumedAt.current) activeMs.current += Date.now() - resumedAt.current;
    resumedAt.current = null;
    setState('finished');
    refreshStats();
  }, [refreshStats]);

  const reset = useCallback(() => {
    samples.current = [];
    setTripId(null);
    setStartedAt(null);
    setRoute([]);
    setStats(EMPTY);
    setState('idle');
  }, []);

  const save = useCallback(async (name?: string) => {
    if (!tripId) return null;
    if (!samples.current.length) {
      await deleteTrip(tripId);
      reset();
      return null;
    }
    const t = buildTrip(tripId, name?.trim() || `Drive ${new Date(startedAt ?? Date.now()).toLocaleString()}`);
    await saveTrip(t, samples.current);
    const id = tripId;
    reset();
    return id;
  }, [tripId, buildTrip, startedAt, reset]);

  const discard = useCallback(async () => {
    if (tripId) await deleteTrip(tripId);
    reset();
  }, [tripId, reset]);

  const value = useMemo<RecorderCtx>(() => ({ state, tripId, startedAt, stats, route, start, pause, resume, finish, save, discard }),
    [state, tripId, startedAt, stats, route, start, pause, resume, finish, save, discard]);
  return <RecorderContext.Provider value={value}>{children}</RecorderContext.Provider>;
}

export function useTripRecorder(): RecorderCtx {
  const c = useContext(RecorderContext);
  if (!c) throw new Error('useTripRecorder outside provider');
  return c;
}

/** Drafts left behind by an interrupted recording (crash, tab closed). */
export async function findDraftTrips(): Promise<Trip[]> {
  return (await db.trips.toArray()).filter((t) => t.notes === '__draft__');
}
