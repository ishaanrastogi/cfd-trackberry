import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSettings } from '../hooks/settings';
import { useGps } from '../hooks/gps';
import { useOnline } from '../hooks/misc';
import { Banner, Segmented, Switch } from '../components/ui';
import { IconBack } from '../components/Icons';
import { ENV } from '../services/config';
import { isTrafficConfigured, testTrafficKey } from '../services/traffic';
import type { TrafficApiVersion, TrafficProvider } from '../types';

export default function TrafficSettingsPage() {
  const navigate = useNavigate();
  const { settings: s, update, trafficProxyUrl, trafficCfg: cfg } = useSettings();
  const here = cfg.provider === 'here';
  const gps = useGps();
  const online = useOnline();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const configured = isTrafficConfigured(cfg);

  const runTest = async () => {
    if (!gps.sample) { setResult({ ok: false, message: 'A GPS fix is needed to test against a nearby road. Open LIVE and allow location first.' }); return; }
    setTesting(true);
    setResult(await testTrafficKey(cfg, gps.sample.lat, gps.sample.lon));
    setTesting(false);
  };

  return (
    <div className="page">
      <div className="row"><button className="icon-btn" onClick={() => navigate('/settings')} aria-label="Back"><IconBack /></button><div><h1 className="page-title">Traffic provider</h1><div className="page-sub">{here ? 'HERE' : 'TomTom'} live traffic & incidents</div></div></div>

      <div className="card">
        <div className="field">
          <div className="label">Traffic provider</div>
          <Segmented<TrafficProvider> ariaLabel="Traffic provider" value={s.trafficProvider} onChange={(v) => { update({ trafficProvider: v }); setResult(null); }} options={[{ value: 'tomtom', label: 'TomTom' }, { value: 'here', label: 'HERE' }]} />
          <div className="help">{here ? 'HERE\'s free Base plan includes 30,000 traffic map tiles and 5,000 traffic requests a month.' : 'TomTom\'s free plan includes 200,000 traffic map tiles and 2,500 incident lookups a month, with no card needed.'} Both need a free API key.</div>
        </div>
      </div>

      {!configured ? <Banner kind="info"><strong>Traffic is not set up yet.</strong> The map works without it. Add a free {here ? 'HERE' : 'TomTom'} API key below (or at build time with <code>{here ? 'VITE_HERE_API_KEY' : 'VITE_TOMTOM_API_KEY'}</code>) to show live congestion colours and incidents.</Banner>
        : <Banner kind="ok">Traffic is configured {!here && trafficProxyUrl ? 'via your proxy' : (here ? s.hereKey : s.tomtomKey) ? 'with your key (stored in this browser)' : 'with the build-time key'}.</Banner>}
      {!online && <Banner kind="warn">You are offline. Live traffic needs an internet connection.</Banner>}

      <div className="card">
        <div className="setting-row"><div className="grow"><div className="t">Traffic overlay</div><div className="d">Colour roads by current flow relative to free-flow speed.</div></div><Switch checked={s.trafficEnabled} onChange={(v) => update({ trafficEnabled: v })} label="Traffic overlay" /></div>
        <div className="setting-row"><div className="grow"><div className="t">Incidents</div><div className="d">Accidents, closures and road works on the map and in a list.</div></div><Switch checked={s.trafficIncidents} onChange={(v) => update({ trafficIncidents: v })} label="Incidents" /></div>
        <div className="field" style={{ padding: '12px 0' }}>
          <div className="label">Auto refresh every {s.trafficRefreshS} s</div>
          <input type="range" min={60} max={600} step={30} value={s.trafficRefreshS} onChange={(e) => update({ trafficRefreshS: Number(e.target.value) })} aria-label="Refresh interval" />
          <div className="help">Longer intervals use fewer API requests. Data is labelled STALE if no successful refresh happened within twice this interval.</div>
        </div>
        {!here && <div className="field">
          <div className="label">API version</div>
          <Segmented<TrafficApiVersion> ariaLabel="API version" value={s.trafficApiVersion} onChange={(v) => update({ trafficApiVersion: v })} options={[{ value: 'v1', label: 'TomTom Maps (v1)' }, { value: 'orbis', label: 'Orbis (v2)' }]} />
          <div className="help">TomTom recommends Orbis for new integrations; your key must have the matching product enabled.</div>
        </div>}
      </div>

      <div className="card col" style={{ gap: 12 }}>
        {here ? <div className="field">
          <label htmlFor="herekey">HERE API key</label>
          <input id="herekey" className="input" type="password" autoComplete="off" value={s.hereKey} onChange={(e) => update({ hereKey: e.target.value })} placeholder={ENV.hereKey ? 'Using key from build configuration' : 'Paste your key'} />
          <div className="help">Stored only in this browser.</div>
        </div> : <>
        <div className="field">
          <label htmlFor="ttkey">TomTom API key</label>
          <input id="ttkey" className="input" type="password" autoComplete="off" value={s.tomtomKey} onChange={(e) => update({ tomtomKey: e.target.value })} placeholder={ENV.tomtomKey ? 'Using key from build configuration' : 'Paste your key'} />
          <div className="help">Stored only in this browser. Never paste a key you cannot restrict.</div>
        </div>
        <div className="field">
          <label htmlFor="proxy">Secure proxy URL (optional)</label>
          <input id="proxy" className="input" value={s.trafficProxyUrl} onChange={(e) => update({ trafficProxyUrl: e.target.value })} placeholder={ENV.trafficProxyUrl || 'https://your-proxy.example.workers.dev'} />
          <div className="help">If set, requests go to this URL (same paths as api.tomtom.com) and no key is sent from the browser. The proxy adds the secret server-side.</div>
        </div>
        </>}
        <button className="btn" onClick={runTest} disabled={!configured || testing || !online}>{testing ? 'Testing…' : 'Test connection at my location'}</button>
        {result && <Banner kind={result.ok ? 'ok' : 'danger'}>{result.message}</Banner>}
      </div>

      <div className="card">
        <div className="card-title">How to get a key</div>
        {here ? <ol className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Sign up for free at platform.here.com (Base plan).</li>
          <li>Open Access Manager › Apps, create an app, then create an <b>API key</b> for it.</li>
          <li>Optionally restrict the key to your site, e.g. <code>ishaanrastogi.github.io</code>, under the key's trusted domains.</li>
          <li>Paste it above, or add it as the <code>VITE_HERE_API_KEY</code> repository secret so the GitHub Actions build embeds it.</li>
        </ol> : <ol className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Create a free account at developer.tomtom.com (no card needed) and open the Dashboard.</li>
          <li>Create an API key with the <b>Traffic API</b> (and Map Display if using Orbis) products enabled.</li>
          <li>Restrict the key to your site, e.g. <code>https://&lt;username&gt;.github.io</code>, in the key settings.</li>
          <li>Paste it above, or add it as the <code>VITE_TOMTOM_API_KEY</code> repository secret so the GitHub Actions build embeds it.</li>
        </ol>}
        <p className="tiny dim" style={{ marginTop: 10 }}>Any key in a static website is visible to visitors. Domain restriction limits misuse. Usage is subject to the provider's terms and free-tier quotas; this app never fabricates traffic data and shows a clear state when traffic is unavailable or stale.</p>
      </div>
    </div>
  );
}
