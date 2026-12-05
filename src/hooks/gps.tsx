import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GpsSample, GpsStatus, RawFix } from '../types';
import { GpsProcessor, signalQuality, toRawFix } from '../utils/gpsProcessor';
import { useSettings } from './settings';

type Listener = (s: GpsSample) => void;

export interface GpsState {
  status: GpsStatus;
  error: string | null;
  /** Latest accepted (validated) sample. */
  sample: GpsSample | null;
  /** Latest raw fix (accepted or rejected) — for diagnostics only. */
  lastFix: RawFix | null;
  lastRejection: string | null;
  acceptedCount: number;
  rejectedCount: number;
  /** Heading for the map marker (last reliable heading). */
  markerHeading: number | null;
  /** Measured average interval between accepted fixes (s), informational only. */
  avgIntervalS: number | null;
}

interface GpsCtx extends GpsState {
  start: () => void;
  stop: () => void;
  subscribe: (l: Listener) => () => void;
  /** Reset distance bridging (used on trip pause/resume). */
  resetProcessor: () => void;
  supported: boolean;
}

const GpsContext = createContext<GpsCtx | null>(null);

const LOST_AFTER_MS = 5000;

export function GpsProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const supported = typeof navigator !== 'undefined' && !!navigator.geolocation;
  const [state, setState] = useState<GpsState>({
    status: supported ? 'idle' : 'unsupported',
    error: supported ? null : 'This browser does not support the Geolocation API.',
    sample: null, lastFix: null, lastRejection: null, acceptedCount: 0, rejectedCount: 0, markerHeading: null, avgIntervalS: null,
  });
  const watchId = useRef<number | null>(null);
  const listeners = useRef(new Set<Listener>());
  const processor = useRef(new GpsProcessor({ accuracyThresholdM: settings.accuracyThresholdM, smoothing: settings.smoothing }));
  const lastAcceptedAt = useRef<number>(0);
  const intervalEma = useRef<number | null>(null);

  useEffect(() => {
    processor.current.setOptions({ accuracyThresholdM: settings.accuracyThresholdM, smoothing: settings.smoothing });
  }, [settings.accuracyThresholdM, settings.smoothing]);

  const onPosition = useCallback((pos: GeolocationPosition) => {
    const fix = toRawFix(pos);
    const r = processor.current.process(fix);
    if (r.accepted) {
      const s = r.sample;
      lastAcceptedAt.current = Date.now();
      if (s.dt != null && !s.afterGap) intervalEma.current = intervalEma.current == null ? s.dt : intervalEma.current * 0.9 + s.dt * 0.1;
      setState((st) => ({
        ...st, status: 'active', error: null, sample: s, lastFix: fix, acceptedCount: st.acceptedCount + 1,
        markerHeading: processor.current.lastReliableHeading, avgIntervalS: intervalEma.current,
      }));
      listeners.current.forEach((l) => l(s));
    } else {
      setState((st) => ({
        ...st,
        status: st.status === 'requesting' || st.status === 'idle' ? 'acquiring' : st.status,
        lastFix: fix, lastRejection: r.reason, rejectedCount: st.rejectedCount + 1,
      }));
    }
  }, []);

  const onError = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setState((st) => ({ ...st, status: 'denied', error: 'Location permission was denied.' }));
      if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setState((st) => ({ ...st, status: st.sample ? 'lost' : 'unavailable', error: 'Position unavailable — no GPS fix. Move to open sky.' }));
    } else {
      // TIMEOUT: keep watching; the watchdog shows "lost" if fixes stop.
      setState((st) => ({ ...st, status: st.sample ? 'lost' : 'acquiring', error: 'Waiting for GPS fix (timeout).' }));
    }
  }, []);

  const start = useCallback(() => {
    if (!supported || watchId.current != null) return;
    setState((st) => ({ ...st, status: 'requesting', error: null }));
    watchId.current = navigator.geolocation.watchPosition(onPosition, onError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000,
    });
  }, [supported, onPosition, onError]);

  const stop = useCallback(() => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    processor.current.reset();
    setState((st) => ({ ...st, status: supported ? 'idle' : 'unsupported' }));
  }, [supported]);

  // Watchdog: declare signal lost if fixes stop arriving.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (watchId.current == null) return;
      if (lastAcceptedAt.current && Date.now() - lastAcceptedAt.current > LOST_AFTER_MS) {
        setState((st) => (st.status === 'active' ? { ...st, status: 'lost' } : st));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-start if permission was previously granted.
  useEffect(() => {
    if (!supported || !navigator.permissions?.query) return;
    navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((p) => {
      if (p.state === 'granted') start();
      if (p.state === 'denied') setState((st) => ({ ...st, status: 'denied', error: 'Location permission is blocked for this site.' }));
      p.onchange = () => {
        if (p.state === 'granted') start();
        if (p.state === 'denied') setState((st) => ({ ...st, status: 'denied' }));
      };
    }).catch(() => undefined);
  }, [supported, start]);

  useEffect(() => () => { if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current); }, []);

  const subscribe = useCallback((l: Listener) => {
    listeners.current.add(l);
    return () => { listeners.current.delete(l); };
  }, []);

  const resetProcessor = useCallback(() => processor.current.reset(), []);

  const value = useMemo<GpsCtx>(() => ({ ...state, start, stop, subscribe, resetProcessor, supported }), [state, start, stop, subscribe, resetProcessor, supported]);
  return <GpsContext.Provider value={value}>{children}</GpsContext.Provider>;
}

export function useGps(): GpsCtx {
  const c = useContext(GpsContext);
  if (!c) throw new Error('useGps outside provider');
  return c;
}

export function useSignalQuality() {
  const { sample, status } = useGps();
  if (status !== 'active' || !sample) return 'none' as const;
  return signalQuality(sample.accuracy);
}

/** Is the latest sample current? (The watchdog flips status to "lost" after 5 s without fixes.) */
export function useSampleFresh(): boolean {
  const { sample, status } = useGps();
  return status === 'active' && sample != null;
}
