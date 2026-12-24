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
import { dayPart, findTest, parseCommand, parseTestSpec, spokenTestName, testFromSpec, type NovaCommand } from '../utils/novaCommands';
import { uid } from '../utils/id';
import { useCrew } from '../hooks/crew';
import { lastCar } from '../hooks/cars';
import { ofCar } from '../utils/cars';
import { NOVA_CHAT } from '../services/config';
import { novaChat } from '../services/novaChat';
import { toast } from './ui';

/* ---- Tiny store so the mic button(s) can show what Nova's ears are doing ---- */
let earState: EarState = 'off';
let ears: NovaEars | null = null;
let lastTap = 0;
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
  const cars = useCrew().profile?.cars ?? [];
  const ctx = useRef({ s, gps, rec, navigate, cars });
  ctx.current = { s, gps, rec, navigate, cars };
  const on = s.novaVoiceCommands && listenSupported();

  useEffect(() => {
    if (!on) return;
    const say = (text: string) => novaSay(text, 'alert', true);
    const e = new NovaEars({
      onState: setEarState,
      onHeard: (t) => toast(`🎙 “${t}”`),
      onProblem: (code) => {
        if (code === 'not-allowed' || code === 'service-not-allowed') { if (Date.now() - lastTap < 1500) toast('Nova can’t use the microphone. Allow it for this site in your browser settings.'); return; }
        if (code === 'network') toast('Nova needs internet to understand speech on this phone.');
        else if (code === 'audio-capture') toast('No microphone found, or another app is using it.');
      },
      shortWake: () => ctx.current.s.novaShortWake !== false,
      onWake: (w) => { vibrate(30); say(w.greeting ? novaLines.greet(dayPart(), w.greeting) : novaLines.listening()); },
      onCommand: (text, w) => {
        // Mic button with only a greeting ("Good morning Nova"): greet back instead of "didn't catch that".
        if (w && !/[a-z0-9]/i.test(text)) { say(w.greeting ? novaLines.greet(dayPart(), w.greeting) : novaLines.listening()); return; }
        // Answer to "Which test?": a bare "20 to 80" counts as a test.
        if (askedTest) { askedTest = false; const spec = parseTestSpec(text); if (spec) { void run({ type: 'test', spec }); return; } }
        const c = parseCommand(text);
        // Short wake ("Hi, how was your day?") that isn't a command is probably chatter in the car: stay quiet.
        if (c.type === 'unknown' && w?.short) return;
        void run(c);
      },
    });
    let askedTest = false;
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
          if (!c.spec && !c.current) {
            // Never guess: ask which test instead of arming whatever is selected.
            askedTest = true;
            say(novaLines.whichTestToRun());
            e.expectReply(9000);
            return;
          }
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
          const pb = t ? personalBest(ofCar(runs, ctx.current.cars, lastCar(ctx.current.cars)?.id ?? null), t.id) : null;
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
          if (NOVA_CHAT && s.novaChat !== false && s.groqKey?.trim()) { await chat(c.text); return; }
          say(novaLines.notUnderstood());
      }
    }
    /** Small talk through Groq. Nova then listens for an answer without the wake word, so it feels like a conversation. */
    let chatting: AbortController | null = null;
    async function chat(text: string) {
      const { s, gps, rec } = ctx.current;
      chatting?.abort();
      const ac = new AbortController();
      chatting = ac;
      const v = gps.sample && gps.status === 'active' ? gps.sample.filteredSpeed : null;
      const car = s.activeVehicleId ? await db.vehicles.get(s.activeVehicleId).catch(() => undefined) : undefined;
      const r = await novaChat(text, s.groqKey ?? '', s.groqModel ?? '', {
        persona: s.novaPersona ?? 'engineer',
        name: s.novaAddress.trim(),
        localTime: new Date().toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'long' }),
        speed: v != null && v > 1 ? (s.speedUnit === 'mph' ? `${Math.round(v * 2.236936)} mph` : `${Math.round(v * 3.6)} km/h`) : null,
        trip: rec.state === 'recording' ? 'recording a drive' : rec.state === 'paused' ? 'paused' : 'not recording',
        car: car ? [car.nickname, car.make, car.model].filter(Boolean).join(', ') : null,
      }, s.novaRemember !== false, ac.signal);
      if (chatting !== ac) return; // a newer question took over
      chatting = null;
      if (!r.ok) {
        say(r.reason === 'offline' ? novaLines.chatOffline() : r.reason === 'badkey' ? novaLines.chatBadKey() : r.reason === 'limit' ? novaLines.chatBusy() : novaLines.notUnderstood());
        return;
      }
      novaSay(r.reply, 'alert', true, () => e.expectReply(8000));
    }

    return () => { chatting?.abort(); e.destroy(); if (ears === e) ears = null; setEarState('off'); };
  }, [on]);

  useEffect(() => { if (ears) ears.lang = listenLang(s.novaListenLang); }, [on, s.novaListenLang]);
  // Talk-back on: listen for "Hey NOVA" all the time the app is open. Phones that need a tap to start the
  // mic (iPhone) or that stopped listening get restarted on the next tap anywhere in the app.
  useEffect(() => {
    const e = ears;
    if (!e) return;
    if (!s.novaWakeWord) { e.stopAll(); return; }
    e.startWake();
    const retry = () => { lastTap = Date.now(); if (ears && ctx.current.s.novaWakeWord && ears.current !== 'wake') ears.startWake(); };
    const evs = ['touchend', 'click'] as const;
    evs.forEach((n) => window.addEventListener(n, retry, { capture: true, passive: true }));
    const vis = () => { if (document.visibilityState === 'visible' && ears && ctx.current.s.novaWakeWord) ears.startWake(); };
    document.addEventListener('visibilitychange', vis);
    return () => { evs.forEach((n) => window.removeEventListener(n, retry, true)); document.removeEventListener('visibilitychange', vis); };
  }, [on, s.novaWakeWord]);

  return null;
}

/** Talk-back switch: tap to turn Nova's listening on or off. While on, say "Hey / Hello / Hi / Yo NOVA". */
export function NovaMicButton({ className = '' }: { className?: string }) {
  const { settings: s, update } = useSettings();
  const state = useEarState();
  if (!s.novaVoiceCommands || !listenSupported()) return null;
  const on = s.novaWakeWord;
  const tap = () => {
    lastTap = Date.now();
    unlockNova();
    if (novaSpeaking()) novaStop();
    if (on) {
      update({ novaWakeWord: false });
      ears?.stopAll();
      beep(520, 70, 0.08);
      toast('Talk-back off');
    } else {
      update({ novaWakeWord: true });
      ears?.startWake(); // inside the tap, so iPhone lets the mic start
      beep(990, 70, 0.08);
      toast('Talk-back on. Say “Hey NOVA” or “Good morning NOVA”, then your command.');
    }
  };
  const listening = on && state === 'wake';
  const label = !on ? 'Talk-back off. Tap to turn on' : listening ? 'Listening for “Hey NOVA”. Tap to turn off' : 'Talk-back on, waiting for the mic. Tap to turn off';
  return (
    <button className={`nova-mic ${on ? (listening ? 'wake' : 'pending') : 'off'} ${className}`} onClick={tap} aria-pressed={on} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3" />
        {!on && <path d="M4 4l16 16" />}
      </svg>
      <span className="nova-mic-label">{on ? 'ON' : 'OFF'}</span>
      {listening && <span className="nova-mic-dot" />}
    </button>
  );
}
