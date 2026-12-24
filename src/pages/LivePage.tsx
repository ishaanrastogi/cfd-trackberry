import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LiveMap, type TrafficStatus } from '../components/LiveMap';
import { Speedometer } from '../components/Speedometer';
import { SignalBars } from '../components/GpsStatus';
import { Banner, Modal, Segmented, Switch, Tile, toast } from '../components/ui';
import { IconExpand, IconLayers, IconLocate, IconMute, IconPause, IconPlay, IconShrink, IconStop, IconTraffic, IconVolume } from '../components/Icons';
import { SAFETY_TEXT } from '../components/SafetyNotice';
import { useGps, useSampleFresh, useSignalQuality } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useTripRecorder } from '../hooks/tripRecorder';
import { useNow, useOnline } from '../hooks/misc';
import { MAP_STYLES } from '../services/mapStyles';
import { isTrafficConfigured, providerName, trafficFreshness } from '../services/traffic';
import { releaseWakeLock, requestWakeLock } from '../services/wakeLock';
import { novaStop } from '../services/nova';
import { fmtAgo, fmtDistance, fmtDuration, fmtSpeed, fmtTime, headingToCompass } from '../utils/format';
import { distanceFromM, distanceLabel, speedFromMs, speedLabel } from '../utils/units';
import { SMOOTHING_LABEL } from '../utils/filters';
import type { MapStyleId, SmoothingMode } from '../types';

export default function LivePage() {
  const gps = useGps();
  const fresh = useSampleFresh();
  const quality = useSignalQuality();
  const { settings, update, maptilerKey, trafficCfg, resolvedTheme } = useSettings();
  const rec = useTripRecorder();
  const online = useOnline();
  const now = useNow(5000);
  const navigate = useNavigate();

  const [follow, setFollow] = useState(true);
  const [bearing, setBearing] = useState(0);
  const [recenter, setRecenter] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [showStyles, setShowStyles] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [traffic, setTraffic] = useState<TrafficStatus>({ lastSuccess: null, lastAttempt: null, lastError: null, incidents: [], incidentsFetchedAt: null });
  const [showSummary, setShowSummary] = useState(false);
  const [tripName, setTripName] = useState('');
  const [sessionMax, setSessionMax] = useState(0);
  const liveRef = useRef<HTMLDivElement>(null);

  // Session peak (since GPS started on this page), from validated samples.
  useEffect(() => gps.subscribe((s) => setSessionMax((m) => Math.max(m, s.speed))), [gps.subscribe]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the screen awake during live driving (where supported).
  useEffect(() => {
    if (!settings.keepScreenAwake || gps.status !== 'active') return;
    void requestWakeLock();
    const onVis = () => { if (document.visibilityState === 'visible') void requestWakeLock(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); void releaseWakeLock(); };
  }, [settings.keepScreenAwake, gps.status]);

  const sample = gps.sample;
  // Show the accepted position; before the first accepted fix, show the rough (rejected) one so the map isn't empty.
  const lastFix = gps.lastFix;
  const position = useMemo(() => {
    if (sample) return { lat: sample.lat, lon: sample.lon, accuracy: sample.accuracy };
    if (lastFix) return { lat: lastFix.lat, lon: lastFix.lon, accuracy: lastFix.accuracy };
    return null;
  }, [sample, lastFix]);
  const configured = isTrafficConfigured(trafficCfg);
  const freshness = trafficFreshness({ configured, enabled: settings.trafficEnabled, online, lastSuccess: traffic.lastSuccess, lastError: traffic.lastError, refreshS: settings.trafficRefreshS, now });
  const recording = rec.state === 'recording' || rec.state === 'paused';

  const toggleFullscreen = async () => {
    const next = !fullscreen;
    setFullscreen(next);
    try {
      if (next && liveRef.current?.requestFullscreen) await liveRef.current.requestFullscreen();
      else if (!next && document.fullscreenElement) await document.exitFullscreen();
    } catch { /* CSS fallback already applied */ }
  };
  useEffect(() => {
    const h = () => { if (!document.fullscreenElement) setFullscreen(false); };
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  const onEndTrip = () => {
    rec.finish();
    setTripName('');
    setShowSummary(true);
  };
  const onSave = async () => {
    const id = await rec.save(tripName);
    setShowSummary(false);
    if (id) { toast('Trip saved'); navigate(`/history/trip/${id}`); } else toast('Nothing recorded — trip discarded');
  };
  const onDiscard = async () => {
    await rec.discard();
    setShowSummary(false);
    toast('Trip discarded');
  };

  const speedForDisplay = fresh && sample ? sample.filteredSpeed : null;
  const unit = settings.speedUnit;

  return (
    <div ref={liveRef} className={`live ${fullscreen ? 'fullscreen' : ''}`}>
      {/* Upright, the map fills whatever the speed and trip button leave free, so both fit on one screen. */}
      <div className="live-top">
      <section className="live-map" aria-label="Map">
        <LiveMap
          position={position}
          heading={gps.markerHeading}
          route={rec.route}
          gapLines={rec.gapLines}
          follow={follow}
          orientation={settings.mapOrientation}
          onBearing={setBearing}
          onFollowChange={setFollow}
          mapStyle={settings.mapStyle}
          theme={resolvedTheme}
          maptilerKey={maptilerKey}
          traffic={{ ...trafficCfg, enabled: settings.trafficEnabled, incidents: settings.trafficIncidents, refreshS: settings.trafficRefreshS, online }}
          onTrafficStatus={setTraffic}
          onMapError={setMapError}
          recenterSignal={recenter}
        />
        <div className="map-overlay-tl">
          <button className={`icon-btn compass-btn ${settings.mapOrientation === 'heading' ? 'on' : ''}`}
            onClick={() => { const o = settings.mapOrientation === 'heading' ? 'north' : 'heading'; update({ mapOrientation: o }); setFollow(true); toast(o === 'heading' ? 'Map follows your direction' : 'North up'); }}
            aria-label={settings.mapOrientation === 'heading' ? 'Map follows driving direction. Tap for north up' : 'North up. Tap to follow driving direction'} aria-pressed={settings.mapOrientation === 'heading'}>
            <svg viewBox="0 0 24 24" width="22" height="22" style={{ transform: `rotate(${-bearing}deg)`, transition: 'transform .3s' }} aria-hidden="true"><path d="M12 2 L16 12 L12 10.5 L8 12 Z" fill="#ef4444" /><path d="M12 22 L8 12 L12 13.5 L16 12 Z" fill="currentColor" opacity=".55" /></svg>
            <span className="compass-label">{settings.mapOrientation === 'heading' ? 'FOLLOW' : 'N'}</span>
          </button>
          {rec.state === 'recording' && <span className="status-pill"><span className="dot red pulse" />REC {fmtDuration(rec.stats.durationS)}</span>}
          {rec.state === 'paused' && <span className="status-pill"><span className="dot amber" />PAUSED</span>}
          <TrafficChip freshness={freshness} lastSuccess={traffic.lastSuccess} now={now} />
        </div>
        <div className="map-overlay-tr">
          <button className="icon-btn" onClick={() => setShowStyles((s) => !s)} aria-label="Map style" aria-expanded={showStyles}><IconLayers /></button>
          <button className={`icon-btn ${settings.trafficEnabled && configured ? 'on' : ''}`} onClick={() => {
            if (!configured) { toast('Traffic needs a free API key: see Settings › Traffic'); return; }
            update({ trafficEnabled: !settings.trafficEnabled });
          }} aria-label="Toggle traffic overlay" aria-pressed={settings.trafficEnabled}><IconTraffic /></button>
          <button className={`icon-btn ${settings.novaEnabled ? 'on' : ''}`} onClick={() => { const on = !settings.novaEnabled; update({ novaEnabled: on }); if (!on) novaStop(); toast(on ? 'Nova voice on' : 'Nova muted'); }} aria-pressed={settings.novaEnabled} aria-label="Toggle Nova voice alerts">{settings.novaEnabled ? <IconVolume /> : <IconMute />}</button>
          <button className="icon-btn" onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen map'}>{fullscreen ? <IconShrink /> : <IconExpand />}</button>
          <button className={`icon-btn ${follow ? 'on' : ''}`} onClick={() => { setFollow(true); setRecenter((n) => n + 1); }} aria-label="Recenter and follow"><IconLocate /></button>

          {showStyles && (
            <div className="popover" style={{ position: 'absolute', right: 52, top: 0 }}>
              <div className="card-title" style={{ margin: 0 }}>Map style</div>
              {MAP_STYLES.map((m) => {
                const disabled = m.requiresKey && !maptilerKey;
                return (
                  <button key={m.id} className={`btn btn-sm ${settings.mapStyle === m.id ? 'btn-primary' : 'btn-ghost'}`} disabled={disabled}
                    onClick={() => { update({ mapStyle: m.id as MapStyleId }); setShowStyles(false); }} title={m.description}>
                    {m.label}{disabled ? ' (needs key)' : ''}
                  </button>
                );
              })}
              {!maptilerKey && <div className="tiny dim">Satellite needs a MapTiler key (Settings › Map).</div>}
            </div>
          )}
        </div>
        {mapError && <div className="map-overlay-bl"><Banner kind="warn">{mapError}</Banner></div>}
      </section>

      <section className="live-panel" aria-label="Telemetry">
        <GpsGate />
        <div className="live-speedo-wrap">
          <Speedometer speedMs={speedForDisplay} peakMs={Math.max(sessionMax, rec.stats.maxSpeed)} unit={unit} stale={!fresh} compact />
          <div className="tiles grow" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Tile label="Max" value={Math.round(speedFromMs(recording || rec.state === 'finished' ? rec.stats.maxSpeed : sessionMax, unit))} unit={speedLabel(unit)} />
            <Tile label="Avg" value={Math.round(speedFromMs(rec.stats.avgSpeed, unit))} unit={speedLabel(unit)} />
            <Tile label="Distance" value={distanceFromM(rec.stats.distanceM, settings.distanceUnit).toFixed(2)} unit={distanceLabel(settings.distanceUnit)} />
            <Tile label="Time" value={fmtDuration(rec.stats.durationS)} />
          </div>
        </div>

        <div className="live-controls">
          {rec.state === 'idle' && (
            <button className="btn btn-primary btn-lg" onClick={() => { rec.start(); setSessionMax(0); toast('Trip started'); }} disabled={gps.status === 'denied' || gps.status === 'unsupported'}>
              <IconPlay /> START TRIP
            </button>
          )}
          {rec.state === 'recording' && (<>
            <button className="btn btn-lg" onClick={rec.pause}><IconPause /> PAUSE</button>
            <button className="btn btn-primary btn-lg" onClick={onEndTrip}><IconStop /> END TRIP</button>
          </>)}
          {rec.state === 'paused' && (<>
            <button className="btn btn-lg" onClick={rec.resume}><IconPlay /> RESUME</button>
            <button className="btn btn-primary btn-lg" onClick={onEndTrip}><IconStop /> END TRIP</button>
          </>)}
          {rec.state === 'finished' && (
            <button className="btn btn-primary btn-lg" onClick={() => setShowSummary(true)}>REVIEW & SAVE TRIP</button>
          )}
        </div>

      </section>
      </div>

      <section className="live-more" aria-label="GPS and traffic details">
        <details className="more">
          <summary>GPS, smoothing &amp; traffic</summary>
          <div className="more-body">
        <div className="tiles three">
          <Tile label="Heading" value={gps.markerHeading != null && sample?.heading != null ? `${Math.round(sample.heading)}°` : '--'} sub={headingToCompass(sample?.heading ?? null)} />
          <Tile label="Accuracy" value={sample ? `±${Math.round(sample.accuracy)}` : '--'} unit="m" sub={<span className="row" style={{ gap: 6 }}><SignalBars accuracy={fresh && sample ? sample.accuracy : null} /> {quality}</span>} />
          <Tile label="Fix rate" value={gps.avgIntervalS ? (1 / gps.avgIntervalS).toFixed(1) : '--'} unit="Hz" sub="measured, varies by device" />
        </div>

        <div>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div className="card-title" style={{ margin: 0 }}>Speed smoothing</div>
            <div className="row tiny muted">Diagnostics <Switch checked={settings.showDiagnostics} onChange={(v) => update({ showDiagnostics: v })} label="Show diagnostics" /></div>
          </div>
          <Segmented<SmoothingMode> ariaLabel="Speed smoothing" value={settings.smoothing} onChange={(v) => update({ smoothing: v })}
            options={(Object.keys(SMOOTHING_LABEL) as SmoothingMode[]).map((k) => ({ value: k, label: SMOOTHING_LABEL[k] }))} />
          {settings.showDiagnostics && (
            <dl className="kv" style={{ marginTop: 12 }}>
              <dt>Raw GPS speed (device)</dt><dd className="num">{sample?.rawSpeed != null ? fmtSpeed(sample.rawSpeed, unit, 1) : 'not reported'}</dd>
              <dt>Speed used ({sample?.speedSource ?? '-'})</dt><dd className="num">{fmtSpeed(sample?.speed, unit, 1)}</dd>
              <dt>Filtered speed</dt><dd className="num">{fmtSpeed(sample?.filteredSpeed, unit, 1)}</dd>
              <dt>Latitude</dt><dd className="num">{sample ? sample.lat.toFixed(6) : '--'}</dd>
              <dt>Longitude</dt><dd className="num">{sample ? sample.lon.toFixed(6) : '--'}</dd>
              <dt>Altitude</dt><dd className="num">{sample?.altitude != null ? `${sample.altitude.toFixed(0)} m` : '--'}</dd>
              <dt>Last fix</dt><dd className="num">{sample ? fmtTime(sample.t) : '--'}</dd>
              <dt>Interval</dt><dd className="num">{sample?.dt != null ? `${sample.dt.toFixed(2)} s` : '--'}</dd>
              <dt>Accepted / rejected</dt><dd className="num">{gps.acceptedCount} / {gps.rejectedCount}</dd>
              <dt>Last rejection</dt><dd className="small">{gps.lastRejection ?? '—'}</dd>
              <dt>Trip samples / gaps</dt><dd className="num">{rec.stats.sampleCount} / {rec.stats.gapCount}</dd>
            </dl>
          )}
        </div>

        <TrafficPanel freshness={freshness} traffic={traffic} configured={configured} now={now} />
          </div>
        </details>
      </section>

      {showSummary && (
        <Modal title="Trip summary" onClose={() => setShowSummary(false)}>
          <div className="col" style={{ gap: 12 }}>
            <div className="tiles">
              <Tile label="Distance" value={distanceFromM(rec.stats.distanceM, settings.distanceUnit).toFixed(2)} unit={distanceLabel(settings.distanceUnit)} />
              <Tile label="Time taken" value={fmtDuration(rec.stats.durationS)} />
              <Tile label="Average speed" value={speedFromMs(rec.stats.avgSpeed, unit).toFixed(1)} unit={speedLabel(unit)} />
              <Tile label="Max speed" value={speedFromMs(rec.stats.maxSpeed, unit).toFixed(1)} unit={speedLabel(unit)} />
            </div>
            <div className="tiny dim">
              Started {rec.startedAt ? fmtTime(rec.startedAt) : '--'} · {rec.stats.sampleCount} GPS samples{rec.stats.gapCount ? ` · ${rec.stats.gapCount} signal gap(s)` : ''}.
              {rec.stats.estimatedGaps ? ` Includes ${fmtDistance(rec.stats.estimatedM, settings.distanceUnit)} estimated while the app was in the background.` : ''}
              Average speed = distance ÷ recording time (pauses excluded).
            </div>
            <div className="field">
              <label htmlFor="tripname">Trip name (optional)</label>
              <input id="tripname" className="input" value={tripName} onChange={(e) => setTripName(e.target.value)} placeholder="e.g. Morning commute" />
            </div>
            <div className="row">
              <button className="btn btn-danger grow" onClick={onDiscard}>Discard</button>
              <button className="btn btn-primary grow" onClick={onSave}>Save trip</button>
            </div>
            <div className="tiny dim">{fmtDistance(rec.stats.distanceM, settings.distanceUnit)} recorded with phone GPS. Phones pause GPS for web apps in the background, so any distance driven while you were away is estimated (dashed on the map).</div>
          </div>
        </Modal>
      )}

      {!settings.safetyAcknowledged && (
        <Modal title="Before you drive" onClose={() => update({ safetyAcknowledged: true })}>
          <div className="col" style={{ gap: 12 }}>
            <Banner kind="danger"><strong>{SAFETY_TEXT}</strong></Banner>
            <Banner kind="warn">Performance testing is only permitted on closed, legal test tracks. Do not speed or drive dangerously on public roads.</Banner>
            <p className="small muted">CFD TRACKBERRY uses your phone&apos;s GPS. Accuracy and update rate depend on your device, sky view and browser. Recording may stop if the screen locks or the browser goes to the background.</p>
            <button className="btn btn-primary btn-block" onClick={() => update({ safetyAcknowledged: true })}>I understand</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function TrafficChip({ freshness, lastSuccess, now }: { freshness: ReturnType<typeof trafficFreshness>; lastSuccess: number | null; now: number }) {
  if (freshness === 'unconfigured' || freshness === 'disabled') return null;
  const map = {
    live: { dot: 'green', text: `Traffic live · ${fmtAgo(lastSuccess, now)}` },
    stale: { dot: 'amber', text: `Traffic STALE · ${fmtAgo(lastSuccess, now)}` },
    loading: { dot: 'amber', text: 'Traffic loading…' },
    offline: { dot: 'red', text: 'Traffic offline' },
    error: { dot: 'red', text: 'Traffic unavailable' },
  } as const;
  const m = map[freshness as keyof typeof map];
  return <span className="status-pill"><span className={`dot ${m.dot}`} />{m.text}</span>;
}

function TrafficPanel({ freshness, traffic, configured, now }: { freshness: ReturnType<typeof trafficFreshness>; traffic: TrafficStatus; configured: boolean; now: number }) {
  const { settings, trafficCfg } = useSettings();
  const name = providerName(trafficCfg);
  if (!configured) {
    return (
      <div>
        <div className="card-title">Live traffic</div>
        <p className="small muted">Traffic integration has not been configured. The map works normally without it. Add a free {name} API key in <Link to="/settings/traffic">Settings › Traffic</Link> to show live congestion and incidents.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="row-between">
        <div className="card-title" style={{ margin: 0 }}>Live traffic · {name}</div>
        <Link className="tiny" to="/settings/traffic">Configure</Link>
      </div>
      {freshness === 'disabled' && <p className="small muted" style={{ marginTop: 6 }}>Overlay is off. Tap the traffic button on the map to enable.</p>}
      {freshness !== 'disabled' && (<>
        <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
          <Legend color="#2fbf71" label="Free flow" />
          <Legend color="#f59e0b" label="Moderate" />
          <Legend color="#ef4444" label="Heavy" />
          <Legend color="#7f1d1d" label="Severe" />
        </div>
        <dl className="kv" style={{ marginTop: 10 }}>
          <dt>Status</dt><dd className={freshness === 'live' ? 'quality-good' : freshness === 'stale' || freshness === 'loading' ? 'quality-fair' : 'quality-poor'}>{freshness.toUpperCase()}</dd>
          <dt>Last successful refresh</dt><dd>{traffic.lastSuccess ? `${fmtTime(traffic.lastSuccess)} (${fmtAgo(traffic.lastSuccess, now)})` : 'never'}</dd>
          <dt>Auto refresh</dt><dd>every {settings.trafficRefreshS}s</dd>
          {traffic.incidentsFetchedAt && (<><dt>Incidents updated</dt><dd>{fmtTime(traffic.incidentsFetchedAt)}</dd></>)}
        </dl>
        {traffic.lastError && <div style={{ marginTop: 8 }}><Banner kind="warn">{traffic.lastError}</Banner></div>}
        {freshness === 'stale' && <div style={{ marginTop: 8 }}><Banner kind="warn">Traffic data is not current. Showing the last successfully loaded data.</Banner></div>}
        {settings.trafficIncidents && traffic.incidents.length > 0 && (
          <div className="list" style={{ marginTop: 10, maxHeight: 220, overflow: 'auto' }}>
            {traffic.incidents.slice(0, 20).map((i) => (
              <div key={i.id} className="list-item" style={{ cursor: 'default' }}>
                <span className={`dot ${i.magnitude >= 3 ? 'red' : i.magnitude === 2 ? 'amber' : 'green'}`} />
                <div className="grow">
                  <div className="li-title">{i.category}{i.roads.length ? ` · ${i.roads.join(', ')}` : ''}</div>
                  <div className="li-sub">{i.description}{i.from ? ` — ${i.from}${i.to ? ` → ${i.to}` : ''}` : ''}</div>
                  <div className="li-sub">{i.delayS ? `Delay ${Math.round(i.delayS / 60)} min · ` : ''}{i.lastReportTime ? `Reported ${fmtAgo(Date.parse(i.lastReportTime), now)}` : i.startTime ? `Since ${new Date(i.startTime).toLocaleString()}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        {settings.trafficIncidents && traffic.incidentsFetchedAt && traffic.incidents.length === 0 && <p className="tiny dim" style={{ marginTop: 8 }}>No incidents reported in the visible area.</p>}
      </>)}
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return <span className="row tiny muted" style={{ gap: 6 }}><span style={{ width: 18, height: 4, borderRadius: 2, background: color, display: 'inline-block' }} />{label}</span>;
}

const IS_IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function LocationHelp() {
  return IS_IOS ? (
    <ol className="small" style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.5 }}>
      <li>iPhone <b>Settings › Privacy &amp; Security › Location Services</b>: turn it <b>On</b>.</li>
      <li>In that list open <b>Safari Websites</b>: choose <b>While Using the App</b> (or Ask Next Time) and turn <b>Precise Location</b> on.</li>
      <li>In Safari tap <b>aA</b> in the address bar › <b>Website Settings</b> › <b>Location</b> › <b>Allow</b>, then reload.</li>
    </ol>
  ) : (
    <div className="small" style={{ marginTop: 6 }}>Tap the lock / settings icon next to the address › Permissions › Location › Allow, then reload. Also check the phone&apos;s Location setting is on.</div>
  );
}

/** GPS permission / unavailable / lost states. */
function GpsGate() {
  const gps = useGps();
  const { settings } = useSettings();
  if (gps.status === 'active') return null;
  if (gps.status === 'unsupported') return <Banner kind="danger">This browser does not support GPS location. On iPhone use Safari; on Android use Chrome.</Banner>;
  if (gps.status === 'denied') return (
    <Banner kind="danger">
      <strong>Location is blocked.</strong> CFD TRACKBERRY needs your location to measure speed.
      <LocationHelp />
      <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={() => window.location.reload()}>Reload</button></div>
    </Banner>
  );
  if (gps.status === 'idle') return (
    <div className="card red-edge">
      <div className="row-between">
        <div>
          <div style={{ fontWeight: 800 }}>Enable GPS</div>
          <div className="small muted">Your location stays on this device. It is used to show live speed and record trips.</div>
        </div>
        <button className="btn btn-primary" onClick={gps.start}>Allow</button>
      </div>
    </div>
  );
  // Fixes are arriving but all are too rough (typically iPhone "Precise Location" off, or indoors).
  const rough = gps.lastFix && gps.lastFix.accuracy > settings.accuracyThresholdM;
  if (rough && gps.lastFix) return (
    <Banner kind="warn">
      <strong>Location is only approximate (±{Math.round(gps.lastFix.accuracy)} m).</strong> Speed needs ±{settings.accuracyThresholdM} m or better.
      {gps.lastFix.accuracy > 500
        ? (IS_IOS ? <> Turn on <b>Precise Location</b>: Settings › Privacy &amp; Security › Location Services › Safari Websites › Precise Location.</> : <> Turn on precise / high-accuracy location in your phone settings.</>)
        : <> Go outside with a clear view of the sky and wait a few seconds.</>}
    </Banner>
  );
  if (gps.status === 'lost') return <Banner kind="warn"><strong>GPS signal lost.</strong> Speed shown is not current. Recording resumes automatically when the signal returns, and the gap is marked in the trip.</Banner>;
  if (gps.status === 'unavailable') return <Banner kind="warn"><strong>No GPS fix.</strong> Check Location Services is on, then move to an area with a clear view of the sky.<LocationHelp /></Banner>;
  return <Banner kind="info">Finding your location…</Banner>;
}
