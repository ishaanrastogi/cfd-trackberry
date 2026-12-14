import { useEffect, useState } from 'react';
import { useSettings } from '../hooks/settings';
import { useOnline } from '../hooks/misc';
import { Banner, Switch } from './ui';
import { DEFAULT_GROQ_MODEL, forgetAll, forgetFact, GROQ_MODELS, loadMemory, onMemoryChange, testGroqKey } from '../services/novaChat';

/** Settings › Nova: Groq key for chat, and what Nova remembers about you. */
export function NovaChatSettings() {
  const { settings: s, update } = useSettings();
  const online = useOnline();
  const [facts, setFacts] = useState<string[]>([]);
  const [show, setShow] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    const load = () => { void loadMemory().then((m) => setFacts(m.facts)); };
    load();
    return onMemoryChange(load);
  }, []);
  const key = s.groqKey ?? '';
  const model = s.groqModel || DEFAULT_GROQ_MODEL;
  const run = async () => { setTesting(true); setResult(await testGroqKey(key, model)); setTesting(false); };
  return (
    <div style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
      <div className="label tiny upper muted" style={{ marginBottom: 6, fontWeight: 700 }}>Chat with Nova (Groq)</div>
      <p className="tiny dim" style={{ margin: '0 0 8px', lineHeight: 1.5 }}>
        Add a free Groq API key and Nova can chat: anything you say after "Hey NOVA" that isn't a command gets a short spoken reply, and you can answer back without saying "Hey NOVA" again. Get a key at <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com/keys</a>. Commands still work offline without it.
      </p>
      <div className="field">
        <label>Groq API key</label>
        <div className="row">
          <input className="input" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={key} onChange={(e) => { update({ groqKey: e.target.value.trim() }); setResult(null); }} placeholder="gsk_…" />
          <button className="btn btn-sm btn-ghost" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
        </div>
        <div className="help">Stored on this phone only (and in your backups). What you say to Nova in chat is sent to Groq.</div>
      </div>
      <div className="field" style={{ marginTop: 8 }}>
        <label>Model</label>
        <select className="select" value={model} onChange={(e) => { update({ groqModel: e.target.value }); setResult(null); }}>
          {GROQ_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </div>
      <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={run} disabled={!key || testing || !online}>{testing ? 'Testing…' : 'Test key'}</button>
      {result && <div style={{ marginTop: 8 }}><Banner kind={result.ok ? 'ok' : 'warn'}>{result.message}</Banner></div>}
      {!!key && <>
        <div className="setting-row"><div className="grow"><div className="t">Chat</div><div className="d">Turn off to keep the key but go back to commands only.</div></div><Switch checked={s.novaChat !== false} onChange={(v) => update({ novaChat: v })} label="Chat" /></div>
        <div className="setting-row"><div className="grow"><div className="t">Remember me</div><div className="d">Nova keeps short notes about you (your name, car, music, goals) on this phone and uses them in later chats. Tell her "forget that" to remove something.</div></div><Switch checked={s.novaRemember !== false} onChange={(v) => update({ novaRemember: v })} label="Remember me" /></div>
      </>}
      {(facts.length > 0 || !!key) && (
        <div style={{ marginTop: 8 }}>
          <div className="tiny upper muted" style={{ fontWeight: 700, marginBottom: 6 }}>What Nova remembers ({facts.length})</div>
          {!facts.length && <div className="tiny dim">Nothing yet. Chat with her and she'll learn about you.</div>}
          <div className="col" style={{ gap: 4 }}>
            {facts.map((f, i) => (
              <div key={`${i}-${f}`} className="row-between" style={{ gap: 8 }}>
                <span className="tiny">{f}</span>
                <button className="btn btn-sm btn-ghost" onClick={() => void forgetFact(i)} aria-label={`Forget: ${f}`}>✕</button>
              </div>
            ))}
          </div>
          {facts.length > 0 && <button className="btn btn-sm btn-ghost" style={{ marginTop: 6 }} onClick={() => void forgetAll()}>Forget everything</button>}
        </div>
      )}
    </div>
  );
}
