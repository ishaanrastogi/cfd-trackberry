import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../database/db';
import { personalBest, saveTestDefinition } from '../database/repo';
import { useGps } from '../hooks/gps';
import { useSettings } from '../hooks/settings';
import { useTripRecorder } from '../hooks/tripRecorder';
import { fusion } from '../services/fusionService';
import { novaBus } from '../services/novaBus';
import { NovaEars, listenSupported, type EarState } from '../services/novaListen';
import { novaLines, novaSay, novaStop, novaSpeaking, unlockNova } from '../services/nova';
import { beep, vibrate } from '../services/alerts';
import { BUILT_IN_TESTS } from '../utils/performance';
import { findTest, parseCommand, spokenTestName, testFromSpec, type NovaCommand } from '../utils/novaCommands';
import { uid } from '../utils/id';
import { toast } from './ui';

/* ---- Tiny store so the mic button(s) can show what Nova's ears are doing ---- */
let earState: EarState = 'off';
let ears: NovaEars | null = null;
const subs = new Set<() => void>();
const setEarState = (s: EarState) => { earState = s; subs.forEach((f) => f()); };
const useEarState = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => earState, () => earState);

/** Language for the recogniser: the setting, else the phone's English variant, else US English. */
function listenLang(setting: string): string {
  if (setting) return setting;
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return /^en\b/i.test(nav) ? nav : 'en-US';
}

/** Headless controller: Nova's ears plus what each voice command does. Lives inside the router. */
export function NovaVoice() {
  const { settings: s } = useSettings();
  const gps = useGps();
  const rec = useTripRecorder();
  const navigate = useNavigate();
  const ctx = useRef({ s, gps, rec, navigate });
  ctx.current = { s, gps, rec, navigate };
  const on = s.novaVoiceCommands && listenSupported();

  useEffect(() => {
    if (!on) return;
    const say = (text: string) => novaSay(text, 'alert', true);
    const e = new NovaEars({
      onState: (st) => { setEarState(st); if (st === 'blocked') say(novaLines.micBlocked()); },
      onHeard: (t) => toast(`🎙 “${t}”`),
      onWake: () => { vibrate(30); say(novaLines.listening()); },
      onCommand: (text) => { void run(parseCommand(text)); },
    });
    ears = e;

    async function run(c: NovaCommand) {
      const { s, gps, rec, navigate } = ctx.current;
      switch (c.type) {
        case 'startTrip':
          if (rec.state === 'recording' || rec.state === 'paused') { say(novaLines.tripAlready()); return; }
          if (rec.state === 'finished') { say(novaLines.tripUnsaved()); navigate('/live'); return; }
          rec.start();
          navigate('/live');
          if (!s.novaTripAnnouncements || !s.novaEnabled) say(novaLines.tripStart());
          return;
        case 'stopTrip':
          if (rec.state !== 'recording' && rec.state !== 'paused') { say(novaLines.noTrip()); return; }
          rec.finish();
          navigate('/live');
          if (!s.novaTripAnnouncements || !s.novaEnabled) say(novaLines.tripEnded());
          return;
        case 'pauseTrip':
          if (rec.state !== 'recording') { say(novaLines.noTrip()); return; }
          rec.pause();
          if (!s.novaTripAnnouncements || !s.novaEnabled) say(novaLines.tripPause());
          return;
        case 'resumeTrip':
          if (rec.state !== 'paused') { say(rec.state === 'recording' ? novaLines.tripAlready() : novaLines.noTrip()); return; }
          rec.resume();
          if (!s.novaTripAnnouncements || !s.novaEnabled) say(novaLines.tripResume());
          return;
        case 'test': {
          let testId: string | null = null;
          if (c.spec) {
            const custom = await db.testDefinitions.toArray();
            const found = findTest(c.spec, [...BUILT_IN_TESTS, ...custom]);
            if (found) testId = found.id;
            else { const def = testFromSpec(c.spec, uid('test_')); await saveTestDefinition(def); testId = def.id; }
            say(novaLines.settingUp(spokenTestName(found?.name ?? c.spec.label)));
          }
          novaBus.send({ type: 'arm', testId: testId ?? '' });
          navigate('/performance');
          return;
        }
        case 'cancel':
          if (!novaBus.send({ type: 'cancel' })) say(novaLines.nothingArmed());
          return;
        case 'recalibrate': {
          if (fusion.access === 'needs-permission' || fusion.access === 'denied' || fusion.access === 'unsupported') { say(novaLines.recalNeedsTap()); return; }
          const release = fusion.acquire();
          fusion.engine.recalibrate();
          say(novaLines.recalHold());
          window.setTimeout(() => {
            const ok = fusion.engine.isStill(1500) && (ctx.current.gps.sample?.speed ?? 0) < 1;
            say(ok ? novaLines.recalDone() : novaLines.recalFailed());
            release();
          }, 3500);
          return;
        }
        case 'best': {
          if (!c.spec) { say(novaLines.whichTest()); return; }
          const [custom, runs] = await Promise.all([db.testDefinitions.toArray(), db.runs.toArray()]);
          const t = findTest(c.spec, [...BUILT_IN_TESTS, ...custom]);
          const pb = t ? personalBest(runs, t.id) : null;
          say(novaLines.best(spokenTestName(t?.name ?? c.spec.label), pb?.result.elapsedS != null ? pb.result.elapsedS.toFixed(2) : null));
          return;
        }
        case 'speed': {
          const v = gps.sample && gps.status === 'active' ? gps.sample.filteredSpeed : null;
          if (v == null) { say(novaLines.noSpeed()); return; }
          say(novaLines.speedNow(s.speedUnit === 'mph' ? `${Math.round(v * 2.236936)} miles per hour` : `${Math.round(v * 3.6)} kilometres per hour`));
          return;
        }
        case 'help':
          say(novaLines.help());
          return;
        default:
          say(novaLines.notUnderstood());
      }
    }
    return () => { e.destroy(); if (ears === e) ears = null; setEarState('off'); };
  }, [on]);

  useEffect(() => { if (ears) ears.lang = listenLang(s.novaListenLang); }, [on, s.novaListenLang]);
  // Turning the wake word off stops listening straight away. Turning it on waits for a tap (iPhone rule).
  useEffect(() => { if (ears && !s.novaWakeWord) ears.stopWake(); }, [on, s.novaWakeWord]);

  return null;
}

/** The talk button: small round mic. Tap = Nova listens for one command (and starts wake listening if on). */
export function NovaMicButton({ className = '' }: { className?: string }) {
  const { settings: s } = useSettings();
  const state = useEarState();
  if (!s.novaVoiceCommands || !listenSupported()) return null;
  const tap = () => {
    unlockNova();
    if (novaSpeaking()) novaStop();
    const e = ears;
    if (!e) return;
    if (state === 'blocked') { toast('Microphone is blocked. Allow it for this site in your browser settings.'); return; }
    if (state === 'command') { e.stopAll(); if (s.novaWakeWord) e.startWake(); return; }
    beep(990, 70, 0.08);
    if (s.novaWakeWord) e.startWake();
    e.listenOnce();
  };
  const label = state === 'command' ? 'Nova is listening' : state === 'wake' ? 'Nova is listening for “Hey NOVA”. Tap to talk now' : 'Talk to Nova';
  return (
    <button className={`nova-mic ${state} ${className}`} onClick={tap} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3" />
      </svg>
      {state === 'command' && <span className="nova-mic-label">Listening…</span>}
      {state === 'wake' && <span className="nova-mic-dot" />}
    </button>
  );
}
