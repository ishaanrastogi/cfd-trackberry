import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LiveMap, type TrafficStatus } from '../components/LiveMap';
import { Speedometer } from '../components/Speedometer';
import { GMeter } from '../components/GMeter';
import { SignalBars } from '../components/GpsStatus';
import { Banner, Modal, Segmented, Switch, Tile, toast } from '../components/ui';
import { IconExpand, IconGauge, IconLayers, IconLocate, IconMap, IconPause, IconPlay, IconShrink, IconStop, IconTraffic, IconWarn } from '../components/Icons';
import { SAFETY_TEXT } from '../components/SafetyNotice';
import { useGps, useSampleFresh, useSignalQuality } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useTripRecorder } from '../hooks/tripRecorder';
import { useActiveVehicle, useNow, useOnline } from '../hooks/misc';
import { MAP_STYLES } from '../services/mapStyles';
import { isTrafficConfigured, trafficFreshness } from '../services/traffic';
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
  const { settings, update, tomtomKey, maptilerKey, trafficProxyUrl } = useSettings();
  const rec = useTripRecorder();
  const { vehicle } = useActiveVehicle();
  const online = useOnline();
  const now = useNow(5000);
  const navigate = useNavigate();

  const [follow, setFollow] = useState(true);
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
  const position = useMemo(() => (sample ? { lat: sample.lat, lon: sample.lon, accuracy: sample.accuracy } : null), [sample]);
  const trafficCfg = { key: tomtomKey, proxyUrl: trafficProxyUrl, version: settings.trafficApiVersion };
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
    <div ref={liveRef} className={`live ${settings.liveLayout === 'telemetry' ? 'telemetry' : ''} ${fullscreen ? 'fullscreen' : ''}`}>
      <section className="live-map" aria-label="Map">
        <LiveMap
          position={position}
          heading={gps.markerHeading}
          route={rec.route}
          follow={follow}
          onFollowChange={setFollow}
          mapStyle={settings.mapStyle}
          maptilerKey={maptilerKey}
          traffic={{ ...trafficCfg, enabled: settings.trafficEnabled, incidents: settings.trafficIncidents, refreshS: settings.trafficRefreshS, online }}
          onTrafficStatus={setTraffic}
          onMapError={setMapError}
          recenterSignal={recenter}
        />
        <div className="map-overlay-tl">
          <div className="speed-badge" aria-label="Current GPS speed">
            <div className="v num">{speedForDisplay == null ? '--' : Math.round(speedFromMs(speedForDisplay, unit))}</div>
            <div className="u">{speedLabel(unit)} · GPS</div>
          </div>
          <TrafficChip freshness={freshness} lastSuccess={traffic.lastSuccess} now={now} />
          {rec.state === 'recording' && <span className="status-pill"><span className="dot red pulse" />REC {fmtDuration(rec.stats.durationS)}</span>}
          {rec.state === 'paused' && <span className="status-pill"><span className="dot amber" />PAUSED</span>}
          <button className="status-pill" style={{ cursor: 'pointer', color: 'inherit' }} onClick={() => { const on = !settings.novaEnabled; update({ novaEnabled: on }); if (!on) novaStop(); toast(on ? 'Nova voice on' : 'Nova muted'); }} aria-pressed={settings.novaEnabled} aria-label="Toggle Nova voice alerts">
            <span className={`dot ${settings.novaEnabled ? 'red' : ''}`} />NOVA {settings.novaEnabled ? 'ON' : 'MUTED'}
          </button>
        </div>
        <div className="map-overlay-tr">
          <button className="icon-btn" onClick={() => setShowStyles((s) => !s)} aria-label="Map style" aria-expanded={showStyles}><IconLayers /></button>
          <button className={`icon-btn ${settings.trafficEnabled && configured ? 'on' : ''}`} onClick={() => {
            if (!configured) { toast('Traffic not configured — see Settings › Traffic'); return; }
            update({ trafficEnabled: !settings.trafficEnabled });
          }} aria-label="Toggle traffic overlay" aria-pressed={settings.trafficEnabled}><IconTraffic /></button>
          <button className="icon-btn" onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen map'}>{fullscreen ? <IconShrink /> : <IconExpand />}</button>
          <button className="icon-btn" onClick={() => update({ liveLayout: settings.liveLayout === 'map' ? 'telemetry' : 'map' })} aria-label="Toggle map / telemetry layout">{settings.liveLayout === 'map' ? <IconGauge /> : <IconMap />}</button>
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
        {settings.showGMeter && <div className="map-gmini show-landscape"><GMeter size={130} compact /></div>}
        <div className="map-overlay-br">
          <button className={`icon-btn ${follow ? 'on' : ''}`} onClick={() => { setFollow(true); setRecenter((n) => n + 1); }} aria-label="Recenter and follow"><IconLocate /></button>
        </div>
        {mapError && <div className="map-overlay-bl" style={{ right: 60 }}><Banner kind="warn">{mapError}</Banner></div>}
      </section>

      <section className="live-panel" aria-label="Telemetry">
        <GpsGate />
        <div className="live-speedo-wrap">
          <Speedometer speedMs={speedForDisplay} peakMs={Math.max(sessionMax, rec.stats.maxSpeed)} unit={unit} stale={!fresh} compact={settings.liveLayout === 'map'} />
          <div className="tiles grow" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Tile label="Max" value={Math.round(speedFromMs(recording || rec.state === 'finished' ? rec.stats.maxSpeed : sessionMax, unit))} unit={speedLabel(unit)} />
            <Tile label="Avg" value={Math.round(speedFromMs(rec.stats.avgSpeed, unit))} unit={speedLabel(unit)} />
            <Tile label="Distance" value={distanceFromM(rec.stats.distanceM, settings.distanceUnit).toFixed(2)} unit={distanceLabel(settings.distanceUnit)} />
            <Tile label="Time" value={fmtDuration(rec.stats.durationS)} />
          </div>
        </div>

        <div className="live-controls">
          {rec.state === 'idle' && (
            <button className="btn btn-primary btn-lg" onClick={() => { rec.start(); setSessionMax(0); toast(vehicle ? `Trip started · ${vehicle.nickname || vehicle.model}` : 'Trip started'); }} disabled={gps.status === 'denied' || gps.status === 'unsupported'}>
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
        {!vehicle && rec.state === 'idle' && <div className="tiny dim center hide-landscape">No vehicle selected — trips will be saved without a vehicle. <Link to="/garage">Choose one</Link></div>}

        <div className="tiles three hide-landscape">
          <Tile label="Heading" value={gps.markerHeading != null && sample?.heading != null ? `${Math.round(sample.heading)}°` : '--'} sub={headingToCompass(sample?.heading ?? null)} />
          <Tile label="Accuracy" value={sample ? `±${Math.round(sample.accuracy)}` : '--'} unit="m" sub={<span className="row" style={{ gap: 6 }}><SignalBars accuracy={fresh && sample ? sample.accuracy : null} /> {quality}</span>} />
          <Tile label="Fix rate" value={gps.avgIntervalS ? (1 / gps.avgIntervalS).toFixed(1) : '--'} unit="Hz" sub="measured, varies by device" />
        </div>

        <div className="card hide-landscape" style={{ padding: 12 }}>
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

        {settings.showGMeter && (
          <div className="card hide-landscape" style={{ padding: 12 }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <div className="card-title" style={{ margin: 0 }}>G-force</div>
              <button className="btn btn-sm btn-ghost" onClick={() => navigate('/track')}>Track mode</button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'center' }}><GMeter size={240} /></div>
          </div>
        )}

        <TrafficPanel freshness={freshness} traffic={traffic} configured={configured} now={now} />

        <div className="banner danger tiny hide-landscape"><IconWarn /><div>{SAFETY_TEXT}</div></div>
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
              Average speed = distance ÷ recording time (pauses excluded). {vehicle ? `Vehicle: ${vehicle.nickname || vehicle.model}.` : 'No vehicle selected.'}
            </div>
            <div className="field">
              <label htmlFor="tripname">Trip name (optional)</label>
              <input id="tripname" className="input" value={tripName} onChange={(e) => setTripName(e.target.value)} placeholder="e.g. Morning commute" />
            </div>
            <div className="row">
              <button className="btn btn-danger grow" onClick={onDiscard}>Discard</button>
              <button className="btn btn-primary grow" onClick={onSave}>Save trip</button>
            </div>
            <div className="tiny dim">{fmtDistance(rec.stats.distanceM, settings.distanceUnit)} recorded with phone GPS. Mobile browsers may pause GPS when the screen locks or the app is in the background.</div>
          </div>
        </Modal>
      )}

      {!settings.safetyAcknowledged && (
        <Modal title="Before you drive" onClose={() => update({ safetyAcknowledged: true })}>
          <div className="col" style={{ gap: 12 }}>
            <Banner kind="danger"><strong>{SAFETY_TEXT}</strong></Banner>
            <Banner kind="warn">Performance testing is only permitted on closed, legal test tracks. Do not speed or drive dangerously on public roads.</Banner>
            <p className="small muted">Henry&apos;s Car Telemetry uses your phone&apos;s GPS. Accuracy and update rate depend on your device, sky view and browser. Recording may stop if the screen locks or the browser goes to the background.</p>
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
  const { settings } = useSettings();
  if (!configured) {
    return (
      <div className="card hide-landscape" style={{ padding: 12 }}>
        <div className="card-title">Live traffic</div>
        <p className="small muted">Traffic integration has not been configured. The map works normally without it. Add a TomTom API key in <Link to="/settings/traffic">Settings › Traffic</Link> to show live congestion and incidents.</p>
      </div>
    );
  }
  return (
    <div className="card hide-landscape" style={{ padding: 12 }}>
      <div className="row-between">
        <div className="card-title" style={{ margin: 0 }}>Live traffic · TomTom</div>
        <Link className="tiny" to="/settings/traffic">Configure</Link>
      </div>
      {freshness === 'disabled' && <p className="small muted" style={{ marginTop: 6 }}>Overlay is off. Tap the traffic button on the map to enable.</p>}
      {freshness !== 'disabled' && (<>
        <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
          <Legend color="#22c55e" label="Free flow" />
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

/** GPS permission / unavailable / lost states. */
function GpsGate() {
  const gps = useGps();
  if (gps.status === 'active') return null;
  if (gps.status === 'unsupported') return <Banner kind="danger">This browser does not support GPS location. Use a modern mobile browser such as Chrome (Android) or Safari (iOS).</Banner>;
  if (gps.status === 'denied') return (
    <Banner kind="danger">
      <strong>Location permission denied.</strong> Henry&apos;s Car Telemetry needs precise location to measure speed. Enable location for this site in your browser settings (iOS: Settings › Safari › Location; Android Chrome: tap the lock icon › Permissions › Location), then reload.
      <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={() => window.location.reload()}>Reload</button></div>
    </Banner>
  );
  if (gps.status === 'idle') return (
    <div className="card red-edge">
      <div className="row-between">
        <div>
          <div style={{ fontWeight: 800 }}>Enable GPS</div>
          <div className="small muted">Precise location is used on this device only to show live speed and record trips.</div>
        </div>
        <button className="btn btn-primary" onClick={gps.start}>Allow</button>
      </div>
    </div>
  );
  if (gps.status === 'lost') return <Banner kind="warn"><strong>GPS signal lost.</strong> Speed shown is not current. Recording will resume automatically when the signal returns; the gap is marked in the trip.</Banner>;
  if (gps.status === 'unavailable') return <Banner kind="warn"><strong>No GPS fix.</strong> Make sure Location Services are on and move to an area with a clear view of the sky.</Banner>;
  return <Banner kind="info">Acquiring GPS fix…{gps.lastRejection ? ` (${gps.lastRejection})` : ''}</Banner>;
}
