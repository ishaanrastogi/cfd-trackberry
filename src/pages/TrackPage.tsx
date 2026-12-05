import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGps, useSampleFresh } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useActiveVehicle } from '../hooks/misc';
import { Speedometer } from '../components/Speedometer';
import { GMeter } from '../components/GMeter';
import { Banner, Modal, toast } from '../components/ui';
import { IconBack, IconFlag, IconWarn } from '../components/Icons';
import { TRACK_TEXT } from '../components/SafetyNotice';
import { LapTimer, type Lap } from '../utils/laps';
import { novaLines, novaSay } from '../services/nova';
import { alertEvent } from '../services/alerts';
import { requestWakeLock, releaseWakeLock } from '../services/wakeLock';
import { downloadText, toCsv } from '../utils/csv';
import { vehicleTitle } from '../utils/vehicleSummary';
import { speedFromMs, speedLabel } from '../utils/units';

const fmtLap = (s: number | null) => {
  if (s == null || !Number.isFinite(s)) return '--:--.--';
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};

/**
 * Track mode: glanceable full-screen layout for closed-circuit use.
 * Large speed, lap timer with a GPS start/finish gate, last/best lap with delta, G-meter.
 */
export default function TrackPage() {
  const gps = useGps();
  const fresh = useSampleFresh();
  const { settings } = useSettings();
  const { vehicle } = useActiveVehicle();
  const navigate = useNavigate();
  const timer = useRef<LapTimer | null>(null);
  const [laps, setLaps] = useState<Lap[]>([]);
  const [lapStart, setLapStart] = useState<number | null>(null);
  const [lastDelta, setLastDelta] = useState<number | null>(null);
  const [peak, setPeak] = useState(0);
  const [ack, setAck] = useState(false);
  const [, tick] = useState(0);
  const lapStartWall = useRef<number | null>(null);

  useEffect(() => { gps.start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void requestWakeLock();
    return () => { void releaseWakeLock(); };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 60);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => gps.subscribe((s) => {
    setPeak((p) => Math.max(p, s.speed));
    const lt = timer.current;
    if (!lt) return;
    const ev = lt.push(s);
    if (!ev) return;
    if (ev.type === 'start') {
      lapStartWall.current = Date.now() - (s.t - ev.t);
      setLapStart(ev.t);
      alertEvent('start', { sound: settings.soundAlerts, vibration: settings.vibrationAlerts });
      novaSay('Lap one. Go!', 'alert');
    } else {
      lapStartWall.current = Date.now() - (s.t - ev.lap.endT);
      setLapStart(ev.lap.endT);
      setLaps([...lt.laps]);
      setLastDelta(ev.deltaS);
      alertEvent('finish', { sound: settings.soundAlerts, vibration: settings.vibrationAlerts });
      const delta = ev.deltaS == null ? null : `${ev.deltaS > 0 ? 'plus' : 'minus'} ${Math.abs(ev.deltaS).toFixed(2)}`;
      novaSay(novaLines.lap(ev.lap.n, fmtLap(ev.lap.timeS).replace(':', ' minutes '), delta, ev.best), 'alert');
    }
  }), [gps.subscribe, settings.soundAlerts, settings.vibrationAlerts]); // eslint-disable-line react-hooks/exhaustive-deps

  const setGate = () => {
    const s = gps.sample;
    if (!s) { toast('Waiting for a GPS fix'); return; }
    const heading = s.heading ?? gps.markerHeading;
    if (heading == null) { toast('Drive slowly across the line so the direction is known, then set it'); return; }
    timer.current = new LapTimer({ lat: s.lat, lon: s.lon, heading, widthM: 30 }, 15);
    setLaps([]); setLapStart(null); setLastDelta(null); lapStartWall.current = null;
    novaSay(novaLines.trackStart(), 'alert');
    toast('Start/finish line set here');
  };

  const best = laps.reduce<Lap | null>((b, l) => (!b || l.timeS < b.timeS ? l : b), null);
  const last = laps[laps.length - 1] ?? null;
  const current = lapStartWall.current ? (Date.now() - lapStartWall.current) / 1000 : null;
  const u = settings.speedUnit;

  return (
    <div className="track">
      <div className="track-top">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Exit track mode"><IconBack /></button>
        <div className="grow tiny upper muted" style={{ fontWeight: 800 }}>Track mode{vehicle ? ` · ${vehicleTitle(vehicle)}` : ''}</div>
        <span className="status-pill"><span className={`dot ${fresh ? 'green' : 'red'} ${fresh ? '' : 'pulse'}`} />{fresh && gps.sample ? `±${Math.round(gps.sample.accuracy)} m` : 'No GPS'}</span>
      </div>

      <div className="track-grid">
        <section className="track-speed">
          <Speedometer speedMs={fresh && gps.sample ? gps.sample.filteredSpeed : null} peakMs={peak} unit={u} stale={!fresh} />
        </section>

        <section className="track-laps">
          <div className="track-current num">{fmtLap(current)}</div>
          <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
            <div className="center"><div className="tile-label">Last</div><div className="num track-sm">{fmtLap(last?.timeS ?? null)}</div></div>
            <div className="center"><div className="tile-label">Best</div><div className="num track-sm red">{fmtLap(best?.timeS ?? null)}</div></div>
            <div className="center"><div className="tile-label">Delta</div><div className={`num track-sm ${lastDelta == null ? '' : lastDelta <= 0 ? 'quality-good' : 'quality-poor'}`}>{lastDelta == null ? '--' : `${lastDelta > 0 ? '+' : ''}${lastDelta.toFixed(2)}`}</div></div>
          </div>
          <button className="btn btn-primary btn-lg btn-block" onClick={setGate}><IconFlag /> {timer.current ? 'RESET LINE HERE' : 'SET START/FINISH HERE'}</button>
          <div className="tiny dim center">{timer.current ? (lapStart ? `Lap ${laps.length + 1} in progress` : 'Line set — cross it to start lap 1') : 'Stop on the start/finish line (or roll across it slowly) and tap to set it. 30 m wide gate.'}</div>
          {laps.length > 0 && (
            <div className="list" style={{ maxHeight: 160, overflow: 'auto' }}>
              {[...laps].reverse().map((l) => (
                <div key={l.n} className="row-between small" style={{ padding: '4px 2px', borderBottom: '1px solid var(--line)' }}>
                  <span className="muted">Lap {l.n}</span>
                  <span className={`num ${best?.n === l.n ? 'red' : ''}`} style={{ fontWeight: 700 }}>{fmtLap(l.timeS)}{l.estimated ? ' est.' : ''}</span>
                </div>
              ))}
              <button className="btn btn-sm btn-ghost" onClick={() => downloadText(toCsv(laps.map((l) => ({ lap: l.n, time_s: l.timeS.toFixed(3), start: new Date(l.startT).toISOString(), end: new Date(l.endT).toISOString(), estimated: l.estimated }))), `hct-laps-${Date.now()}.csv`, 'text/csv')}>Export laps CSV</button>
            </div>
          )}
        </section>

        <section className="track-g">
          {settings.showGMeter ? <GMeter size={260} /> : null}
          <div className="tiny dim center" style={{ marginTop: 4 }}>Peak {Math.round(speedFromMs(peak, u))} {speedLabel(u)}</div>
        </section>
      </div>

      <div className="banner danger tiny"><IconWarn /><div>{TRACK_TEXT} Lap times are from phone GPS (≈1 Hz on many phones) and are approximate.</div></div>

      {!ack && (
        <Modal title="Track mode" onClose={() => setAck(true)}>
          <Banner kind="danger"><strong>{TRACK_TEXT}</strong> Mount the phone securely before you drive. Nova will call out laps so you can keep your eyes on the track.</Banner>
          <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => setAck(true)}>I'm on a closed track</button>
        </Modal>
      )}
    </div>
  );
}
