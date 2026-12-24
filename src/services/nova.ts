/**
 * Nova — voice co-pilot for CFD TRACKBERRY.
 *
 * Ported from the Nova AI assistant (Python: Kokoro TTS / macOS `say`, persona "witty, warm,
 * deeply loyal, calls the user sir"). A static GitHub Pages app cannot run Python, Kokoro or a
 * local LLM, so Nova's voice output is re-implemented in the browser with the Web Speech API
 * (speechSynthesis), which works offline on most phones using the device's built-in voices.
 *
 * Nova speaks short, glanceless alerts so the driver never needs to look at the phone.
 * It never encourages speeding: higher thresholds are spoken as warnings.
 */
import { unlockAudio } from './alerts';
import { NOVA_VOICE } from './config';
import { afterSpeech, beforeSpeech } from './audioFocus';
import type { NovaPersona } from '../types';

export interface NovaConfig {
  enabled: boolean;
  address: string; // how Nova addresses the driver, e.g. "sir"
  voiceURI: string; // '' = auto
  rate: number;
  pitch: number;
  volume: number;
  persona: NovaPersona;
}

let config: NovaConfig = { enabled: true, address: '', voiceURI: '', rate: 1.05, pitch: 1, volume: 1, persona: 'engineer' };
/** The active character (always the race engineer when Nova voice is rolled back). */
export const persona = (): NovaPersona => (NOVA_VOICE ? config.persona : 'engineer');
/** Accent for each character. */
export const personaLang = (p: NovaPersona = persona()) => (p === 'charming' ? 'en-GB' : 'en-US');

export const PERSONAS: { id: NovaPersona; name: string; accent: string; about: string }[] = [
  { id: 'flirty', name: 'Flirty Nova', accent: 'US English', about: 'Playful, teasing and full of compliments. Kept clean.' },
  { id: 'charming', name: 'Charming Nova', accent: 'British English', about: 'Flirty but professional: warm, cheeky, always on task.' },
  { id: 'engineer', name: 'Race engineer Nova', accent: 'US English', about: 'Calm, clear radio calls from the telemetry desk.' },
];
let unlocked = false;
let lastSpokenAt = 0;

export const novaSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

export function setNovaConfig(c: Partial<NovaConfig>) {
  config = { ...config, ...c };
}

export function getVoices(): SpeechSynthesisVoice[] {
  if (!novaSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
}

/** A female voice in the character's accent (US or British). A voice picked in Settings wins if it matches. */
function pickVoice(): SpeechSynthesisVoice | null {
  const voices = getVoices();
  if (!voices.length) return null;
  const lang = personaLang().toLowerCase();
  const inLang = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-').startsWith(lang);
  if (config.voiceURI) {
    const v = voices.find((x) => x.voiceURI === config.voiceURI);
    if (v && (!NOVA_VOICE || inLang(v))) return v;
  }
  const prefs = lang === 'en-gb'
    ? ['Serena', 'Kate', 'Stephanie', 'Martha', 'Google UK English Female', 'Microsoft Libby', 'Microsoft Sonia', 'Microsoft Hazel', 'Female']
    : ['Samantha', 'Ava', 'Allison', 'Susan', 'Zoe', 'Nicky', 'Microsoft Jenny', 'Microsoft Aria', 'Microsoft Zira', 'Google US English', 'Female'];
  for (const p of prefs) {
    const v = voices.find((x) => x.name.includes(p) && inLang(x));
    if (v) return v;
  }
  return voices.find(inLang) ?? voices.find((v) => v.localService) ?? voices[0];
}

/**
 * iOS/Safari only allow speech after a user gesture. Call once from a tap handler;
 * we also install a one-time global listener in `installNovaUnlock`.
 */
export function unlockNova() {
  if (!novaSupported() || unlocked) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance('.');
    u.volume = 0;
    u.rate = 2;
    synth.speak(u);
    synth.getVoices(); // iOS populates voices lazily
    unlocked = true;
  } catch { /* ignore */ }
}

export function installNovaUnlock() {
  if (typeof window === 'undefined') return;
  // iOS Safari only treats touchend / click / keydown as a user activation (not pointerdown/touchstart).
  const events = ['touchend', 'click', 'keydown'] as const;
  const h = () => {
    unlockNova();
    unlockAudio();
    events.forEach((e) => window.removeEventListener(e, h, true));
  };
  events.forEach((e) => window.addEventListener(e, h, { capture: true, passive: true }));
  // Voices load asynchronously in Chrome.
  if (novaSupported()) window.speechSynthesis.onvoiceschanged = () => undefined;
}

export type NovaPriority = 'info' | 'alert';

/** Speak a line. `alert` interrupts whatever Nova is saying. */
const speakingListeners = new Set<(speaking: boolean) => void>();
/** Lets the voice listener pause while Nova talks (so she doesn't hear herself). */
export function onNovaSpeaking(l: (speaking: boolean) => void) { speakingListeners.add(l); return () => { speakingListeners.delete(l); }; }
const emitSpeaking = (b: boolean) => speakingListeners.forEach((l) => l(b));
export const novaSpeaking = () => novaSupported() && (window.speechSynthesis.speaking || window.speechSynthesis.pending);

export function novaSay(text: string, priority: NovaPriority = 'info', force = false, onEnd?: () => void): boolean {
  if (!novaSupported() || (!config.enabled && !force) || !text.trim()) return false;
  const synth = window.speechSynthesis;
  if (priority === 'alert' && (synth.speaking || synth.pending)) synth.cancel();
  // Safari can get stuck "paused" after the page was backgrounded.
  if (synth.paused) synth.resume();
  else if (synth.speaking && Date.now() - lastSpokenAt < 8000 && synth.pending) return false; // don't pile up info lines
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = personaLang();
  u.rate = config.rate;
  u.pitch = config.pitch;
  u.volume = config.volume;
  let ended = false;
  const done = () => {
    if (ended) return;
    ended = true;
    if (!novaSpeaking()) { emitSpeaking(false); afterSpeech(); }
    onEnd?.();
  };
  u.onend = done;
  u.onerror = done;
  // Some browsers never fire onend: fall back to an estimate.
  window.setTimeout(done, 1500 + text.length * 90);
  emitSpeaking(true);
  beforeSpeech();
  synth.speak(u);
  lastSpokenAt = Date.now();
  return true;
}

export function novaStop() {
  if (novaSupported()) window.speechSynthesis.cancel();
}

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
/** Choose the line set for the active character. */
const by = <T,>(m: Record<NovaPersona, T>): T => m[persona()];
/** Optional name: "Good run, Ishaan." Without a name the ", {sir}" part is dropped. */
const sirify = (s: string) => (config.address.trim() ? s.replace(/\{sir\}/g, config.address.trim()) : s.replace(/,? ?\{sir\}/g, ''));

// ---------------- Speed threshold alerts ----------------

export const DEFAULT_SPEED_THRESHOLDS_KMH = [50, 60, 80, 120, 140, 160, 180, 200, 220, 250, 300];

/**
 * Spoken line for crossing a threshold. Nova's personality: a warm, calm race engineer on the telemetry
 * desk. Short, clear radio-style calls. Above 100 km/h every line is a safety reminder, never encouragement.
 */
export function speedLine(value: number, unitWord: string, kmh: number): string {
  const n = `${value} ${unitWord}`;
  if (kmh < 100) return pick(by({
    engineer: [`${n}. Looking smooth.`, `${n}. All good on my side.`, `Copy, ${n}. Nice and steady.`, `${n}. Everything looks healthy.`],
    flirty: [`${n}. Smooth, I like it.`, `${n}. Looking good, babe.`, `${n}. Mmm, nice and steady.`],
    charming: [`${n}. Lovely and smooth.`, `${n}. All rather good, darling.`, `${n}. Very tidy.`],
  }));
  // Above 100 km/h every character gives the same serious safety call.
  if (kmh < 160) return pick([
    `${n}. Check the limit, only if it's legal here.`,
    `${n}. Watch your speed, please.`,
    `Heads up, ${n}. Watch the limit, closed track only.`,
  ]);
  if (kmh < 220) return pick([
    `Warning, ${n}. Closed track only. Stay focused, you're doing fine.`,
    `${n}. Warning, track use only. Smooth hands, eyes up.`,
  ]);
  return pick([
    `Caution, ${n}. That's very fast. Closed track only. Breathe, smooth inputs, I'm watching the data.`,
    `${n}. Warning, track use only. Stay calm and steady, I've got you on telemetry.`,
  ]);
}

/**
 * Detects upward crossings of configured thresholds with hysteresis, so noise around a
 * threshold does not cause repeated announcements. Pure logic — unit-tested.
 */
export class SpeedAlertTracker {
  private armed = new Set<number>();
  private lastAnnounce = 0;
  constructor(private thresholdsKmh: number[], private hysteresisKmh = 5, private minGapMs = 2500) {
    this.setThresholds(thresholdsKmh);
  }
  setThresholds(t: number[]) {
    this.thresholdsKmh = [...new Set(t.filter((x) => Number.isFinite(x) && x > 0))].sort((a, b) => a - b);
    this.armed = new Set(this.thresholdsKmh);
  }
  /** Returns the highest newly crossed threshold (km/h), or null. */
  update(speedKmh: number, now = Date.now()): number | null {
    // Re-arm thresholds the vehicle has dropped well below.
    for (const t of this.thresholdsKmh) if (speedKmh < t - this.hysteresisKmh) this.armed.add(t);
    const crossed = this.thresholdsKmh.filter((t) => this.armed.has(t) && speedKmh >= t);
    if (!crossed.length) return null;
    crossed.forEach((t) => this.armed.delete(t));
    if (now - this.lastAnnounce < this.minGapMs && crossed[crossed.length - 1] < 100) return null;
    this.lastAnnounce = now;
    return crossed[crossed.length - 1];
  }
}

// ---------------- Event lines ----------------

export const novaLines = {
  hello: () => pick(by({
    engineer: [sirify('Nova here, {sir}. Telemetry is live. Ready when you are.'), 'Good to have you back. Systems are green, telemetry is live.', 'Nova on the desk. All sensors look good, have a good session.'],
    flirty: ["Hey hotshot, Nova here. I've missed you. Telemetry's live and I'm all yours.", "Well, look who's back. Systems are green, and I only have eyes for your data.", "Hi babe. Everything's warmed up and ready for you."],
    charming: ["Hello darling, Nova here. Telemetry's live. Do try to behave.", 'Lovely to have you back. Systems are green and I am ready when you are.', 'Evening, love. All sensors are looking rather good. So are you.'],
  })),
  gpsLost: () => pick(by({
    engineer: ["GPS signal lost. Speed readings are paused, I'll call it when it's back.", "We've lost GPS for now. Keep driving normally."],
    flirty: ["Lost the GPS, babe. Don't worry, I'll find you again.", "GPS dropped out. Keep driving, I'm not going anywhere."],
    charming: ["We've lost GPS, darling. Keep calm, I'll tell you when it's back.", 'GPS has wandered off. Carry on normally, love.'],
  })),
  gpsBack: () => pick(by({
    engineer: ["GPS is back. Data is good again.", "Signal restored. We're back on the data."],
    flirty: ['GPS is back. Did you miss me?', "Found you. We're back on the data, babe."],
    charming: ['GPS restored. Splendid.', "Signal's back, darling. All good."],
  })),
  tripStart: (veh?: string) => pick(by({
    engineer: [`Trip started${veh ? ` in ${veh}` : ''}. Recording now. Drive safe.`, `Copy, recording${veh ? ` the ${veh}` : ''}. Have a good drive.`],
    flirty: [`Ooh, a drive${veh ? ` in the ${veh}` : ''}. Recording now. Take me somewhere nice, and drive safe.`, `Recording, babe. Just you, me and the open road. Drive safe.`],
    charming: [`Recording${veh ? ` the ${veh}` : ''}. Off we go, darling. Do drive safely.`, 'Trip started. Lovely. Mind the speed limits, love.'],
  })),
  tripPause: () => by({ engineer: 'Trip paused. Take your time.', flirty: "Paused. I'll wait for you, I always do.", charming: 'Paused. Take your time, love.' }),
  tripResume: () => by({ engineer: 'Recording again. Welcome back.', flirty: "And we're back. Did you miss me?", charming: 'Recording again. Lovely.' }),
  tripEnd: (dist: string, time: string, avg: string, max: string) => by({
    engineer: `Trip complete. ${dist} in ${time}. Average ${avg}, top speed ${max}. Nice drive.`,
    flirty: `Trip done. ${dist} in ${time}. Average ${avg}, top speed ${max}. You looked good out there.`,
    charming: `Trip complete. ${dist} in ${time}. Average ${avg}, top speed ${max}. Very nicely driven, darling.`,
  }),
  armed: (test: string) => by({
    engineer: `${test} armed. Launch when it's safe. I'm watching the data.`,
    flirty: `${test} armed, babe. Closed track only. Show me what you've got when it's safe.`,
    charming: `${test} armed. Closed track only, darling. Launch when it's safe.`,
  }),
  go: () => pick(by({ engineer: ['Go!', 'Timing!', "Clock's running!"], flirty: ['Go, go, go!', "Clock's running, hotshot!"], charming: ['Go!', "And we're timing!"] })),
  result: (test: string, secs: string, pb: boolean) => by({
    engineer: sirify(pb ? `${test}, ${secs} seconds. That's a new personal best. Brilliant work, {sir}.` : `${test}, ${secs} seconds. Good run, {sir}. Reset whenever you're ready.`),
    flirty: pb ? `${test}, ${secs} seconds. New personal best! Okay, I'm impressed.` : `${test}, ${secs} seconds. Not bad, babe. Reset when you're ready and impress me.`,
    charming: pb ? `${test}, ${secs} seconds. A new personal best. Absolutely brilliant, darling.` : `${test}, ${secs} seconds. Rather good. Reset whenever you're ready.`,
  }),
  aborted: () => by({
    engineer: "Run aborted. No problem, come to a stop and we'll go again.",
    flirty: "Run aborted. That's okay, babe. Come back to a stop and we'll go again.",
    charming: "Run aborted. No harm done, darling. Stop and we'll go again.",
  }),
  lap: (n: number, time: string, delta: string | null, best: boolean, pb = false) =>
    pb ? by({
      engineer: sirify(`Lap ${n}, ${time}. That's a new personal best on this track. Brilliant, {sir}.`),
      flirty: `Lap ${n}, ${time}. New personal best on this track! Okay, I'm impressed.`,
      charming: `Lap ${n}, ${time}. A new personal best on this track, darling. Brilliant.`,
    }) :
    best ? by({
      engineer: sirify(`Lap ${n}, ${time}. Fastest lap. Great job, {sir}, keep it up.`),
      flirty: `Lap ${n}, ${time}. Fastest lap! You're making my heart race.`,
      charming: `Lap ${n}, ${time}. Fastest lap, darling. Splendid.`,
    }) : `Lap ${n}, ${time}${delta ? `, ${delta}` : ''}.`,
  trackStart: () => by({
    engineer: "Track mode on. Cross the line when you're ready. I'll call your laps.",
    flirty: "Track mode on. Cross the line when you're ready, I'll be watching every lap.",
    charming: "Track mode on. Cross the line when ready, darling. I'll call your laps.",
  }),
  gForce: (g: string) => `${g} G. Strong numbers.`,

  // ---- Voice command replies ----
  listening: () => pick(by({ engineer: ['Go ahead.', 'Listening.'], flirty: ['Yes, babe?', "I'm all ears."], charming: ['Yes, darling?', "I'm listening."] })),
  /**
   * Reply to "Good morning / afternoon / evening Nova", using the part of the day on the phone's clock.
   * If they said the wrong one (good morning at 8 PM), Nova gently corrects it.
   */
  greet: (part: 'morning' | 'afternoon' | 'evening', said: string | null) => {
    const g = `Good ${part}`;
    const wrong = (said === 'morning' || said === 'afternoon' || said === 'evening') && said !== part;
    if (wrong) return by({
      engineer: sirify(`${g} actually, {sir}. Go ahead.`),
      flirty: `It's ${part}, silly. ${g}, babe. What do you need?`,
      charming: `${g}, darling. It's ${part} by my watch. How can I help?`,
    });
    return pick(by({
      engineer: [sirify(`${g}, {sir}. Go ahead.`), `${g}. Listening.`],
      flirty: [`${g}, babe. What can I do for you?`, `${g}, hotshot. I'm all ears.`],
      charming: [`${g}, darling. How can I help?`, `${g}, love. I'm listening.`],
    }));
  },
  notUnderstood: () => by({
    engineer: "Sorry, I didn't catch that. Try: start a test, 0 to 100.",
    flirty: 'Say that again, babe? Try: start a test, 0 to 100.',
    charming: "Sorry darling, I didn't quite catch that. Try: start a test, 0 to 100.",
  }),
  help: () => 'You can say: start a trip, pause, resume or stop the trip, start a test 0 to 100 or 20 to 80, quarter mile, cancel, recalibrate, what\'s my best 0 to 100, or how fast am I going.',
  tripAlready: () => by({ engineer: 'A trip is already recording.', flirty: "We're already recording, babe.", charming: 'Already recording, darling.' }),
  tripUnsaved: () => 'Please save or discard the last trip on screen first.',
  noTrip: () => by({ engineer: "There's no trip running.", flirty: "There's no trip running, babe.", charming: "There's no trip running, darling." }),
  tripEnded: () => 'Trip ended. Review and save it on screen once you have stopped.',
  settingUp: (test: string) => by({ engineer: `Setting up ${test}.`, flirty: `Ooh, ${test}. Setting it up.`, charming: `${test}. Right away, darling.` }),
  runBusy: () => 'Finish or cancel the current run first.',
  cancelled: () => by({ engineer: 'Test cancelled.', flirty: 'Cancelled. Maybe next time, babe.', charming: 'Cancelled, darling.' }),
  nothingArmed: () => "Nothing's armed right now.",
  recalHold: () => by({ engineer: 'Recalibrating. Hold the phone still.', flirty: "Recalibrating. Stay still for me, babe.", charming: 'Recalibrating. Keep still, darling.' }),
  recalDone: () => by({ engineer: 'Calibrated.', flirty: 'All calibrated. Perfect.', charming: 'Calibrated. Splendid.' }),
  recalFailed: () => 'Too much movement. Try again when the car is parked.',
  recalNeedsTap: () => 'Tap Recalibrate on the Tests screen once, so I can use the motion sensors.',
  best: (test: string, secs: string | null) => secs
    ? by({ engineer: `Your best ${test} is ${secs} seconds.`, flirty: `Your best ${test} is ${secs} seconds. Very impressive.`, charming: `Your best ${test} is ${secs} seconds, darling.` })
    : `No ${test} time yet.`,
  whichCar: () => 'Which car? Tap it on the screen.',
  whichTest: () => 'Which test? Say, for example, best 0 to 100.',
  whichTestToRun: () => by({ engineer: 'Which test? Say, for example, 0 to 100, or 20 to 80.', flirty: 'Which test, babe? Say 0 to 100, or 20 to 80.', charming: 'Which test, darling? Say 0 to 100, or 20 to 80.' }),
  speedNow: (v: string) => `You're doing ${v}.`,
  noSpeed: () => 'No GPS speed right now.',
  chatOffline: () => by({ engineer: "I can only chat when we're online. Commands still work.", flirty: "I need internet to chat, babe. Commands still work though.", charming: "I need the internet for a proper chat, darling. Commands still work." }),
  chatBadKey: () => 'My Groq key was rejected. Check it in Settings, Nova.',
  chatBusy: () => by({ engineer: "I've hit my chat limit for a minute. Commands still work.", flirty: "I'm all talked out for a minute, babe. Try me again soon.", charming: "I need a moment's breather, darling. Try again shortly." }),
  micBlocked: () => 'I need microphone access to hear you. Allow it in your browser settings.',
};

/** "12.4 kilometres", "1 hour 5 minutes" — formats that read well aloud. */
export function spokenDistance(m: number, unit: 'km' | 'mi'): string {
  const v = unit === 'mi' ? m / 1609.344 : m / 1000;
  const word = unit === 'mi' ? 'miles' : 'kilometres';
  if (v < 1) return unit === 'mi' ? `${v.toFixed(2)} miles` : `${Math.round(m)} metres`;
  return `${v.toFixed(1)} ${word}`;
}
export function spokenDuration(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.round(s % 60);
  if (h) return `${h} hour${h > 1 ? 's' : ''} ${m} minute${m === 1 ? '' : 's'}`;
  if (m) return `${m} minute${m === 1 ? '' : 's'}${sec && m < 5 ? ` ${sec} seconds` : ''}`;
  return `${sec} seconds`;
}
