import { useCallback, useEffect, useRef, useState } from 'react';
import { useGps } from './gps';
import { calibrate, gpsG, sensorG, type SensorCalibration } from '../utils/gforce';
import type { GpsSample } from '../types';

export interface GState { lon: number; lat: number; total: number; peakAccel: number; peakBrake: number; peakLeft: number; peakRight: number; peakTotal: number }
const ZERO: GState = { lon: 0, lat: 0, total: 0, peakAccel: 0, peakBrake: 0, peakLeft: 0, peakRight: 0, peakTotal: 0 };

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

export function useGForce(source: 'gps' | 'sensor') {
  const { subscribe } = useGps();
  const [g, setG] = useState<GState>(ZERO);
  const [sensorState, setSensorState] = useState<'unsupported' | 'needs-permission' | 'denied' | 'uncalibrated' | 'active'>(
    typeof window !== 'undefined' && 'DeviceMotionEvent' in window ? 'uncalibrated' : 'unsupported',
  );
  const cal = useRef<SensorCalibration | null>(null);
  const lastAig = useRef<[number, number, number] | null>(null);
  const calBuf = useRef<[number, number, number][] | null>(null);
  const prevSample = useRef<GpsSample | null>(null);
  const filt = useRef({ lon: 0, lat: 0, t: 0 });

  const apply = useCallback((lon: number, lat: number, tau: number) => {
    const now = performance.now();
    const dt = filt.current.t ? (now - filt.current.t) / 1000 : 1;
    filt.current.t = now;
    const a = 1 - Math.exp(-dt / tau);
    filt.current.lon += a * (lon - filt.current.lon);
    filt.current.lat += a * (lat - filt.current.lat);
    const L = filt.current.lon, T = filt.current.lat;
    const total = Math.hypot(L, T);
    setG((p) => ({
      lon: L, lat: T, total,
      peakAccel: Math.max(p.peakAccel, L), peakBrake: Math.max(p.peakBrake, -L),
      peakLeft: Math.max(p.peakLeft, -T), peakRight: Math.max(p.peakRight, T), peakTotal: Math.max(p.peakTotal, total),
    }));
  }, []);

  // GPS-derived source.
  useEffect(() => {
    if (source !== 'gps') return;
    return subscribe((s) => {
      const p = prevSample.current;
      prevSample.current = s;
      if (!p || s.afterGap) return;
      const r = gpsG(p, s);
      if (r) apply(r.lon, r.lat, 0.25);
    });
  }, [source, subscribe, apply]);

  // Motion sensor source.
  useEffect(() => {
    if (source !== 'sensor' || sensorState === 'unsupported') return;
    const ctor = (window as unknown as { DeviceMotionEvent: MotionCtor }).DeviceMotionEvent;
    if (ctor.requestPermission && sensorState === 'uncalibrated' && !cal.current && !lastAig.current) {
      // iOS needs an explicit permission tap; listener will still be attached once granted.
    }
    const h = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      const v: [number, number, number] = [a.x, a.y, a.z];
      lastAig.current = v;
      if (calBuf.current) calBuf.current.push(v);
      if (cal.current) { const r = sensorG(v, cal.current); apply(r.lon, r.lat, 0.15); }
    };
    window.addEventListener('devicemotion', h);
    return () => window.removeEventListener('devicemotion', h);
  }, [source, sensorState, apply]);

  const requestSensor = useCallback(async () => {
    const ctor = (window as unknown as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent;
    if (!ctor) { setSensorState('unsupported'); return false; }
    if (ctor.requestPermission) {
      try {
        const r = await ctor.requestPermission();
        if (r !== 'granted') { setSensorState('denied'); return false; }
      } catch { setSensorState('denied'); return false; }
    }
    setSensorState(cal.current ? 'active' : 'uncalibrated');
    return true;
  }, []);

  /** Average ~1 s of readings while stationary to find "down". */
  const calibrateSensor = useCallback(async () => {
    if (!(await requestSensor())) return false;
    calBuf.current = [];
    await new Promise((r) => setTimeout(r, 1200));
    const buf = calBuf.current;
    calBuf.current = null;
    if (!buf.length) return false;
    const avg = buf.reduce<[number, number, number]>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]).map((x) => x / buf.length) as [number, number, number];
    const c = calibrate(avg);
    if (!c) return false;
    cal.current = c;
    filt.current = { lon: 0, lat: 0, t: 0 };
    setSensorState('active');
    return true;
  }, [requestSensor]);

  const resetPeaks = useCallback(() => setG((p) => ({ ...ZERO, lon: p.lon, lat: p.lat, total: p.total })), []);
  return { g, resetPeaks, sensorState, calibrateSensor };
}
