import { useEffect, useRef } from 'react';
import { useGps } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useTripRecorder } from '../hooks/tripRecorder';
import { useActiveVehicle } from '../hooks/misc';
import { installNovaUnlock, novaLines, novaSay, setNovaConfig, speedLine, SpeedAlertTracker, spokenDistance, spokenDuration } from '../services/nova';
import { msToKmh, KMH_TO_MPH } from '../utils/units';
import { GPS_LOST_DELAY_S } from '../services/config';
import { vehicleTitle } from '../utils/vehicleSummary';

/** Headless component: listens to GPS, trips and settings and lets Nova speak. */
export function NovaCopilot() {
  const { settings: s } = useSettings();
  const { subscribe, status } = useGps();
  const rec = useTripRecorder();
  const { vehicle } = useActiveVehicle();
  const tracker = useRef(new SpeedAlertTracker(s.novaThresholdsKmh));
  const prevStatus = useRef(status);
  const prevRec = useRef(rec.state);
  const lostAt = useRef<number | null>(null);
  const lostTimer = useRef<number | null>(null);
  useEffect(() => () => { if (lostTimer.current) window.clearTimeout(lostTimer.current); }, []);
  const statsRef = useRef(rec.stats);
  statsRef.current = rec.stats;
  const sRef = useRef(s);
  sRef.current = s;

  useEffect(() => { installNovaUnlock(); }, []);
  useEffect(() => {
    setNovaConfig({ enabled: s.novaEnabled, address: s.novaAddress, voiceURI: s.novaVoiceURI, rate: s.novaRate, pitch: s.novaPitch, volume: s.novaVolume, persona: s.novaPersona ?? 'engineer' });
  }, [s.novaEnabled, s.novaAddress, s.novaVoiceURI, s.novaRate, s.novaPitch, s.novaVolume, s.novaPersona]);
  useEffect(() => { tracker.current.setThresholds(s.novaThresholdsKmh); }, [s.novaThresholdsKmh]);

  // Speed threshold call-outs (filtered speed, with hysteresis inside the tracker).
  useEffect(() => subscribe((sample) => {
    const cfg = sRef.current;
    if (!cfg.novaEnabled || !cfg.novaSpeedAlerts) return;
    const kmh = msToKmh(sample.filteredSpeed);
    const t = tracker.current.update(kmh);
    if (t == null) return;
    const value = cfg.speedUnit === 'mph' ? Math.round(t * KMH_TO_MPH) : t;
    const word = cfg.speedUnit === 'mph' ? 'miles per hour' : 'kilometres per hour';
    novaSay(speedLine(value, word, t), 'alert');
  }), [subscribe]);

  // GPS lost / recovered.
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = status;
    if (!s.novaEnabled || !s.novaGpsAlerts) return;
    // GPS often drops for a second or two: only speak if it is still lost after GPS_LOST_DELAY_S,
    // and only say "back" if we said "lost".
    if (status === 'lost' && prev === 'active') {
      if (lostTimer.current) window.clearTimeout(lostTimer.current);
      lostTimer.current = window.setTimeout(() => {
        lostTimer.current = null;
        lostAt.current = Date.now();
        novaSay(novaLines.gpsLost(), 'alert');
      }, GPS_LOST_DELAY_S * 1000);
    }
    if (status === 'active' && prev === 'lost') {
      if (lostTimer.current) { window.clearTimeout(lostTimer.current); lostTimer.current = null; }
      if (lostAt.current) { lostAt.current = null; novaSay(novaLines.gpsBack()); }
    }
  }, [status, s.novaEnabled, s.novaGpsAlerts]);

  // Trip announcements.
  useEffect(() => {
    const prev = prevRec.current;
    prevRec.current = rec.state;
    if (!s.novaEnabled || !s.novaTripAnnouncements || prev === rec.state) return;
    if (rec.state === 'recording' && prev === 'idle') novaSay(novaLines.tripStart(vehicle ? vehicleTitle(vehicle) : undefined));
    else if (rec.state === 'recording' && prev === 'paused') novaSay(novaLines.tripResume());
    else if (rec.state === 'paused') novaSay(novaLines.tripPause());
    else if (rec.state === 'finished') {
      const st = statsRef.current;
      const sp = (ms: number) => s.speedUnit === 'mph' ? `${Math.round(ms * 2.236936)} miles per hour` : `${Math.round(ms * 3.6)} kilometres per hour`;
      novaSay(novaLines.tripEnd(spokenDistance(st.distanceM, s.distanceUnit), spokenDuration(st.durationS), sp(st.avgSpeed), sp(st.maxSpeed)), 'alert');
    }
  }, [rec.state, s.novaEnabled, s.novaTripAnnouncements, s.speedUnit, s.distanceUnit, vehicle]);

  return null;
}
