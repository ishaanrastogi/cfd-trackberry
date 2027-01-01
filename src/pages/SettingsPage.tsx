import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEFAULT_SETTINGS, useSettings } from '../hooks/settings';
import { useCrew } from '../hooks/crew';
import { useInstallPrompt } from '../hooks/misc';
import { Banner, Modal, Segmented, Switch, toast } from '../components/ui';
import { IconChevron, IconHistory, IconUser, IconDownload, IconUpload, IconTrash, IconTraffic } from '../components/Icons';
import { BrandLogo, LogoMark } from '../components/Logo';
import { GPS_DISCLAIMER, SAFETY_TEXT, TRACK_TEXT } from '../components/SafetyNotice';
import { ExportZip } from '../components/ExportZip';
import { createBackup, deleteAllData, restoreBackup, safeSettings } from '../database/backup';
import { db, requestPersistentStorage } from '../database/db';
import { downloadText, toCsv } from '../utils/csv';
import { alertEvent } from '../services/alerts';
import { MAP_STYLES } from '../services/mapStyles';
import { APP_NAME, APP_TAGLINE, APP_VERSION, CREW, ENV } from '../services/config';
import { SMOOTHING_LABEL, SMOOTHING_TAU } from '../utils/filters';
import type { MapStyleId, SmoothingMode, ThemeMode } from '../types';
import { Footer } from '../components/Layout';
import { NovaSettings } from '../components/NovaSettings';
import { useOfflineState } from '../services/offlineReady';

function Row({ t, d, children }: { t: string; d?: string; children: React.ReactNode }) {
  return <div className="setting-row"><div className="grow"><div className="t">{t}</div>{d && <div className="d">{d}</div>}</div>{children}</div>;
}

export default function SettingsPage() {
  const { settings: s, update, reset, maptilerKey } = useSettings();
  const install = useInstallPrompt();
  const offline = useOfflineState();
  const navigate = useNavigate();
  const crew = useCrew();
  const fileRef = useRef<HTMLInputElement>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted?: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      const est = await navigator.storage?.estimate?.();
      const persisted = await navigator.storage?.persisted?.();
      setStorage({ usage: est?.usage, quota: est?.quota, persisted });
    })().catch(() => undefined);
  }, []);

  const doBackup = async () => {
    const b = await createBackup();
    downloadText(JSON.stringify(b), `cfd-trackberry-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    toast('Backup downloaded');
  };
  const doRestore = async (f: File) => {
    try {
      const json = JSON.parse(await f.text());
      const res = await restoreBackup(json, restoreMode);
      const row = await db.settings.get('app');
      if (row?.value) update(safeSettings(row.value, DEFAULT_SETTINGS));
      toast(`Restored ${res.trips} trips and ${res.runs} runs`);
    } catch (e) {
      toast(`Restore failed: ${(e as Error).message}`);
    }
  };
  const exportAllCsv = async () => {
    const [trips, runs] = await Promise.all([db.trips.toArray(), db.runs.toArray()]);
    downloadText(toCsv(trips.filter((t) => t.notes !== '__draft__').map((t) => ({ id: t.id, name: t.name, started: new Date(t.startedAt).toISOString(), duration_s: t.durationS.toFixed(0), distance_km: (t.distanceM / 1000).toFixed(3), avg_kmh: (t.avgSpeed * 3.6).toFixed(1), max_kmh: (t.maxSpeed * 3.6).toFixed(1) }))), 'trackberry-trips.csv', 'text/csv');
    downloadText(toCsv(runs.map((r) => ({ id: r.id, test: r.testName, date: new Date(r.startedAt).toISOString(), completed: r.result.completed, elapsed_s: r.result.elapsedS ?? '', trap_kmh: r.result.trapSpeedKmh ?? '', quality: r.result.quality.grade }))), 'trackberry-runs.csv', 'text/csv');
    toast('CSV files downloaded');
  };

  const mb = (n?: number) => (n == null ? '?' : `${(n / 1024 / 1024).toFixed(1)} MB`);

  return (
    <div className="page">
      <h1 className="page-title">Settings</h1>

      {CREW && <div className="list">
        <Link to="/history" className="list-item history-link"><IconHistory width={24} height={24} /><div className="grow"><div className="li-title">History</div><div className="li-sub">Your trips, runs, laps and personal bests</div></div><IconChevron width={18} height={18} /></Link>
        <Link to="/account" className="list-item"><IconUser width={24} height={24} /><div className="grow"><div className="li-title">Account &amp; crew</div><div className="li-sub">{crew.profile ? `Signed in as ${crew.profile.username}` : 'Sign in or join the leaderboard'}</div></div><IconChevron width={18} height={18} /></Link>
      </div>}

      <div className="card">
        <div className="card-title">Appearance</div>
        <Row t="Theme" d="System follows your phone's light or dark mode."><div style={{ width: 220 }}><Segmented<ThemeMode> ariaLabel="Theme" value={s.theme} onChange={(v) => update({ theme: v })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div></Row>
      </div>

      <div className="card">
        <div className="card-title">Units</div>
        <Row t="Speed"><div style={{ width: 150 }}><Segmented ariaLabel="Speed unit" value={s.speedUnit} onChange={(v) => update({ speedUnit: v })} options={[{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]} /></div></Row>
        <Row t="Distance"><div style={{ width: 150 }}><Segmented ariaLabel="Distance unit" value={s.distanceUnit} onChange={(v) => update({ distanceUnit: v })} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'miles' }]} /></div></Row>
      </div>

      <div className="card">
        <div className="card-title">Speedometer & GPS</div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">Speedometer smoothing</div>
          <Segmented<SmoothingMode> ariaLabel="Smoothing" value={s.smoothing} onChange={(v) => update({ smoothing: v })} options={(Object.keys(SMOOTHING_LABEL) as SmoothingMode[]).map((k) => ({ value: k, label: SMOOTHING_LABEL[k] }))} />
          <div className="help">Time-aware exponential moving average (τ = {SMOOTHING_TAU[s.smoothing]} s). Affects the displayed speed only — recorded and performance data always use raw GPS speed.</div>
        </div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">GPS accuracy threshold: {s.accuracyThresholdM} m</div>
          <input type="range" min={5} max={100} step={5} value={s.accuracyThresholdM} onChange={(e) => update({ accuracyThresholdM: Number(e.target.value) })} aria-label="GPS accuracy threshold" />
          <div className="help">Fixes with worse reported accuracy are rejected.</div>
        </div>
        <Row t="Keep screen awake" d="Uses the Screen Wake Lock API where supported."><Switch checked={s.keepScreenAwake} onChange={(v) => update({ keepScreenAwake: v })} label="Keep screen awake" /></Row>
        <Row t="Show diagnostics" d="Raw and filtered speed, coordinates and rejection info on Live."><Switch checked={s.showDiagnostics} onChange={(v) => update({ showDiagnostics: v })} label="Diagnostics" /></Row>
      </div>

      <NovaSettings />

      <div className="card">
        <div className="card-title">Performance testing</div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">Launch detection threshold: {s.launchThresholdKmh} km/h</div>
          <input type="range" min={0.5} max={5} step={0.5} value={s.launchThresholdKmh} onChange={(e) => update({ launchThresholdKmh: Number(e.target.value) })} aria-label="Launch threshold" />
        </div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">Max interpolation gap: {s.maxInterpolationGapS.toFixed(1)} s</div>
          <input type="range" min={0} max={1.5} step={0.1} value={s.maxInterpolationGapS} onChange={(e) => update({ maxInterpolationGapS: Number(e.target.value) })} aria-label="Max interpolation gap" />
          <div className="help">Threshold crossings are only estimated between valid samples at most this far apart (flagged "est."). Set 0 to disable estimates entirely (results use conservative sample times).</div>
        </div>
        <Row t="Sound alerts" d="Beeps when armed, at launch and at finish."><div className="row"><button className="btn btn-sm btn-ghost" onClick={() => alertEvent('finish', { sound: true, vibration: false })}>Test</button><Switch checked={s.soundAlerts} onChange={(v) => update({ soundAlerts: v })} label="Sound alerts" /></div></Row>
        <Row t="Sensor fusion (Track & launch)" d="Combines GPS with the phone's motion sensors for sharper launch and lap timing and a smoother speedo. Needs a firm phone mount. iPhone asks for Motion access once."><Switch checked={s.sensorFusion} onChange={(v) => update({ sensorFusion: v })} label="Sensor fusion" /></Row>
        <Row t="Vibration alerts" d={'vibrate' in navigator ? 'Supported on this device.' : 'Not supported by this browser (e.g. iOS Safari).'}><div className="row"><button className="btn btn-sm btn-ghost" onClick={() => alertEvent('finish', { sound: false, vibration: true })}>Test</button><Switch checked={s.vibrationAlerts} onChange={(v) => update({ vibrationAlerts: v })} label="Vibration alerts" /></div></Row>
      </div>

      <div className="card">
        <div className="card-title">Map & traffic</div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">Map style</div>
          <Segmented<MapStyleId> ariaLabel="Map style" value={s.mapStyle} onChange={(v) => update({ mapStyle: v })} options={MAP_STYLES.map((m) => ({ value: m.id, label: m.label, disabled: m.requiresKey && !maptilerKey }))} />
        </div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <div className="label">Map direction while driving</div>
          <Segmented<'heading' | 'north'> ariaLabel="Map direction" value={s.mapOrientation} onChange={(v) => update({ mapOrientation: v })} options={[{ value: 'heading', label: 'Follow my direction' }, { value: 'north', label: 'North up' }]} />
        </div>
        <div className="field" style={{ paddingBottom: 12 }}>
          <label htmlFor="mtkey">MapTiler API key (satellite / hybrid)</label>
          <input id="mtkey" className="input" type="password" autoComplete="off" value={s.maptilerKey} onChange={(e) => update({ maptilerKey: e.target.value })} placeholder={ENV.maptilerKey ? 'Using key from build configuration' : 'Optional'} />
          <div className="help">Stored only in this browser. Restrict the key to your website domain in the MapTiler dashboard.</div>
        </div>
        <Link to="/settings/traffic" className="list-item"><IconTraffic width={20} height={20} className="red" /><div className="grow"><div className="li-title">Traffic provider</div><div className="li-sub">TomTom key, overlay, incidents, refresh interval</div></div><IconChevron width={18} height={18} /></Link>
      </div>


      <div className="card">
        <div className="card-title">Export my data</div>
        <ExportZip
          label="Export my data (zip)"
          hint="One zip with a folder for every trip, track session and test. Each folder has CSV, JSON and Excel (.xlsx) files, plus an overview spreadsheet."
          prepare={async (m, progress) => { const r = await m.exportAll(progress); return { ...r, note: `${r.counts.trips} trips, ${r.counts.track} track sessions, ${r.counts.runs} test runs` }; }}
        />
      </div>

      <div className="card">
        <div className="card-title">Data backup & restore</div>
        <Banner kind="warn">All data is stored only in this browser (IndexedDB). It can be lost if you clear browser data, uninstall the app, use private browsing, or change devices. Export a backup regularly. API keys are left out of the file, so keep those somewhere safe yourself.</Banner>
        <div className="col" style={{ marginTop: 12 }}>
          <button className="btn btn-block" onClick={doBackup}><IconDownload /> Export JSON backup</button>
          <div className="row">
            <select className="select" style={{ width: 150 }} value={restoreMode} onChange={(e) => setRestoreMode(e.target.value as 'merge' | 'replace')} aria-label="Restore mode">
              <option value="merge">Merge</option>
              <option value="replace">Replace all</option>
            </select>
            <button className="btn grow" onClick={() => fileRef.current?.click()}><IconUpload /> Restore backup</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void doRestore(f); e.target.value = ''; }} />
          </div>
          <button className="btn btn-block" onClick={exportAllCsv}><IconDownload /> Export CSV (trips and runs)</button>
          {storage && <div className="tiny dim">Storage used {mb(storage.usage)} of {mb(storage.quota)} · persistent: {storage.persisted ? 'yes' : 'no'} {!storage.persisted && <button className="btn btn-sm btn-ghost" onClick={async () => { const ok = await requestPersistentStorage(); toast(ok ? 'Persistent storage granted' : 'Browser declined persistent storage'); setStorage((x) => ({ ...x, persisted: !!ok })); }}>Request</button>}</div>}
          <button className="btn btn-danger btn-block" onClick={() => setConfirmDelete(true)}><IconTrash /> Delete all data</button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Install app</div>
        <p className="small" style={{ marginTop: 0 }}>
          <b>Works offline: </b>
          {offline === 'ready' ? <>Ready. You can turn off mobile data and still open the app, time laps and run tests. Nova still calls out speeds and lap times. Maps, traffic and "Hey Nova" voice commands need internet.</>
            : offline === 'saving' ? <span className="muted">Saving the app to this phone… keep the internet on for a few seconds, then come back here.</span>
            : <span className="muted">Not available in this browser (private browsing turns it off).</span>}
        </p>
        {install.isIos && !install.installed && <p className="small muted">On iPhone, Add to Home Screen is the most reliable way to use it offline: Safari can clear a website's saved files if you don't open it for a while.</p>}
        {install.installed ? <p className="small muted">Installed — running as an app.</p>
          : install.canPrompt ? <button className="btn btn-primary btn-block" onClick={() => void install.prompt()}>Install CFD TRACKBERRY</button>
          : install.isIos ? <p className="small muted">On iPhone/iPad: open in Safari, tap Share, then “Add to Home Screen”.</p>
          : <p className="small muted">Use your browser menu’s “Install app” / “Add to Home screen”. After installation it opens from the home screen even with no internet.</p>}
      </div>

      <details className="more">
        <summary>Privacy, accuracy &amp; safety</summary>
        <div className="more-body">
          <div className="col" style={{ gap: 6 }}>
            <div className="card-title" style={{ margin: 0 }}>Privacy</div>
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
              <li>No analytics, no tracking. Your location history never leaves this device unless you export it.</li>
              {CREW && <li>If you join the crew, your username, picture (if you add one), cars and the times you choose to share are stored with Google Firebase, where the crew can see them. Your email is stored there too, only for signing in. Trips, maps and routes are never sent.</li>}
              <li>Map tiles are requested from the map provider for the area you view (this reveals the approximate map area to the provider, as with any web map).</li>
              <li>When traffic is enabled, tile and incident requests for the visible map area are sent to TomTom (or your proxy).</li>
              <li>If you leave the app during a trip, the two points where the GPS stopped and came back are sent to a public OpenStreetMap routing server to work out the distance.</li>
              <li>API keys you enter are stored only in this browser.</li>
            </ul>
          </div>

          <div className="col" style={{ gap: 6 }}>
            <div className="card-title" style={{ margin: 0 }}>Measurement limitations</div>
            <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
              <li>{GPS_DISCLAIMER}</li>
              <li>Phone GPS usually updates about once per second (some devices faster); the rate is controlled by the device and browser and is not guaranteed.</li>
              <li>Accuracy degrades near tall buildings, tunnels, trees and under bridges. Runs with gaps or poor accuracy are flagged.</li>
              <li>Mobile browsers may pause GPS when the screen locks or the browser is in the background. Keep the app in the foreground while recording.</li>
              <li>Live traffic and maps need an internet connection; GPS can work without mobile data if the device gets satellite fixes.</li>
            </ul>
          </div>

          <div className="col" style={{ gap: 6 }}>
            <div className="card-title" style={{ margin: 0 }}>Safety</div>
            <p className="small muted" style={{ lineHeight: 1.5 }}>{SAFETY_TEXT} {TRACK_TEXT}</p>
            <button className="btn btn-sm btn-ghost" style={{ marginTop: 8 }} onClick={() => { update({ safetyAcknowledged: false }); navigate('/live'); }}>Show safety notice again</button>
          </div>
        </div>
      </details>

      <div className="card">
        <div className="card-title">About</div>
        <div>
          <div className="about-logos"><LogoMark size={56} /><BrandLogo className="about-logo" /></div>
          <div>
            <div className="about-name">
              <div style={{ fontWeight: 800 }}>{APP_NAME}</div>
              <a className="made-by" href="https://solphardlabs.pages.dev/" target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#1d0710" /><path d="M16 3c1 9 4 12 13 13-9 1-12 4-13 13-1-9-4-12-13-13 9-1 12-4 13-13z" fill="#ff6a2b" /></svg>
                <span>Made by <b>Solphard Labs (Henry)</b></span>
              </a>
            </div>
            <div className="small muted">{APP_TAGLINE}</div>
            <div className="tiny dim">Version {APP_VERSION} · Maps: OpenFreeMap / OpenStreetMap contributors{maptilerKey ? ', MapTiler' : ''} · Traffic: TomTom (when configured)</div>
          </div>
        </div>
        <div className="row wrap" style={{ marginTop: 12 }}>
          <button className="btn btn-sm btn-ghost" onClick={() => { reset(); toast('Settings reset to defaults'); }}>Reset settings</button>
          <button className="btn btn-sm btn-ghost" onClick={() => (window as unknown as { __dragyRepair?: () => void }).__dragyRepair?.()}>Repair app (reload latest version)</button>
        </div>
        <div className="tiny dim" style={{ marginTop: 6 }}>Repair clears the app&apos;s saved copy and reloads the newest version. Trips, runs and settings are kept.</div>
      </div>

      {confirmDelete && (
        <Modal title="Delete all data?" onClose={() => setConfirmDelete(false)}>
          <p className="small muted">This permanently deletes every trip, performance run and setting stored by CFD TRACKBERRY in this browser. This cannot be undone.</p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn grow" onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button className="btn btn-danger grow" onClick={async () => { await deleteAllData(); setConfirmDelete(false); toast('All data deleted'); }}>Delete everything</button>
          </div>
        </Modal>
      )}
      <Footer />
    </div>
  );
}
