import { useEffect, useState } from 'react';
import { useSettings } from '../hooks/settings';
import { Banner, Switch } from './ui';
import { getVoices, novaLines, novaSay, novaSupported, setNovaConfig, speedLine, DEFAULT_SPEED_THRESHOLDS_KMH } from '../services/nova';
import { KMH_TO_MPH } from '../utils/units';

export function NovaSettings() {
  const { settings: s, update } = useSettings();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(getVoices());
  const [newT, setNewT] = useState('');
  useEffect(() => {
    if (!novaSupported()) return;
    const h = () => setVoices(getVoices());
    window.speechSynthesis.addEventListener('voiceschanged', h);
    h();
    return () => window.speechSynthesis.removeEventListener('voiceschanged', h);
  }, []);
  const thresholds = [...s.novaThresholdsKmh].sort((a, b) => a - b);
  const test = () => {
    setNovaConfig({ enabled: true, address: s.novaAddress, voiceURI: s.novaVoiceURI, rate: s.novaRate, pitch: s.novaPitch, volume: s.novaVolume });
    const t = thresholds[0] ?? 50;
    const v = s.speedUnit === 'mph' ? Math.round(t * KMH_TO_MPH) : t;
    novaSay(`${novaLines.hello()} ${speedLine(v, s.speedUnit === 'mph' ? 'miles per hour' : 'kilometres per hour', t)}`, 'alert', true);
  };
  const row = (t: string, d: string, checked: boolean, k: keyof typeof s) => (
    <div className="setting-row"><div className="grow"><div className="t">{t}</div><div className="d">{d}</div></div><Switch checked={checked} onChange={(v) => update({ [k]: v })} label={t} /></div>
  );
  return (
    <div className="card">
      <div className="row-between"><div className="card-title" style={{ margin: 0 }}>Nova voice co-pilot</div><span className="chip red">NOVA</span></div>
      {!novaSupported() && <div style={{ marginTop: 10 }}><Banner kind="warn">This browser has no speech synthesis, so Nova cannot speak here.</Banner></div>}
      <p className="tiny dim" style={{ margin: '8px 0 4px', lineHeight: 1.5 }}>Nova is your race engineer on the telemetry desk: warm, calm and clear. She speaks alerts so you never need to look at the phone: speed thresholds, GPS loss, trip start/end summaries and performance call-outs. Uses your device's built-in voices and works offline.</p>
      {row('Nova voice', 'Master switch for all spoken alerts.', s.novaEnabled, 'novaEnabled')}
      {row('Speed alerts', 'Speak when you cross each threshold below (re-arms after slowing 5 km/h below it).', s.novaSpeedAlerts, 'novaSpeedAlerts')}
      <div style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
        <div className="label tiny upper muted" style={{ marginBottom: 8, fontWeight: 700 }}>Speed thresholds (km/h)</div>
        <div className="row wrap" style={{ gap: 6 }}>
          {thresholds.map((t) => (
            <button key={t} className="chip chip-select on" onClick={() => update({ novaThresholdsKmh: thresholds.filter((x) => x !== t) })} aria-label={`Remove ${t} km/h`}>{t} ✕</button>
          ))}
          {!thresholds.length && <span className="tiny dim">No thresholds.</span>}
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <input className="input" style={{ width: 110 }} inputMode="numeric" placeholder="km/h" value={newT} onChange={(e) => setNewT(e.target.value)} />
          <button className="btn btn-sm" onClick={() => { const n = Math.round(Number(newT)); if (n > 0 && n <= 400 && !thresholds.includes(n)) update({ novaThresholdsKmh: [...thresholds, n] }); setNewT(''); }}>Add</button>
          <button className="btn btn-sm btn-ghost" onClick={() => update({ novaThresholdsKmh: DEFAULT_SPEED_THRESHOLDS_KMH })}>Defaults</button>
        </div>
      </div>
      {row('GPS alerts', 'Speak when the GPS signal is lost and when it returns.', s.novaGpsAlerts, 'novaGpsAlerts')}
      {row('Trip announcements', 'Trip start, pause, and an end-of-trip summary (distance, time, average and top speed).', s.novaTripAnnouncements, 'novaTripAnnouncements')}
      {row('Performance call-outs', 'Armed, Go, result and personal-best announcements.', s.novaPerfCallouts, 'novaPerfCallouts')}
      <div className="form-grid" style={{ marginTop: 12 }}>
        <div className="field"><label>Your name (optional)</label><input className="input" value={s.novaAddress} onChange={(e) => update({ novaAddress: e.target.value })} placeholder="e.g. Ishaan" /></div>
        <div className="field"><label>Voice</label>
          <select className="select" value={s.novaVoiceURI} onChange={(e) => update({ novaVoiceURI: e.target.value })}>
            <option value="">Auto (warm, energetic female voice)</option>
            {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
          </select>
        </div>
        <div className="field"><label>Rate {s.novaRate.toFixed(2)}×</label><input type="range" min={0.7} max={1.5} step={0.05} value={s.novaRate} onChange={(e) => update({ novaRate: Number(e.target.value) })} /></div>
        <div className="field"><label>Pitch {s.novaPitch.toFixed(2)}</label><input type="range" min={0.8} max={1.6} step={0.05} value={s.novaPitch} onChange={(e) => update({ novaPitch: Number(e.target.value) })} /></div>
        <div className="field"><label>Volume {Math.round(s.novaVolume * 100)}%</label><input type="range" min={0.2} max={1} step={0.05} value={s.novaVolume} onChange={(e) => update({ novaVolume: Number(e.target.value) })} /></div>
      </div>
      <button className="btn btn-block" style={{ marginTop: 12 }} onClick={test} disabled={!novaSupported()}>Test Nova's voice</button>
      <div className="tiny dim" style={{ marginTop: 8 }}>On iPhone, Nova can only start speaking after you tap something in the app (browser rule). Spoken alerts may stop if the screen locks.</div>
    </div>
  );
}
