/**
 * Nova — voice co-pilot for CFD CREW Dragy.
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

export interface NovaConfig {
  enabled: boolean;
  address: string; // how Nova addresses the driver, e.g. "sir"
  voiceURI: string; // '' = auto
  rate: number;
  pitch: number;
  volume: number;
}

let config: NovaConfig = { enabled: true, address: 'sir', voiceURI: '', rate: 1.1, pitch: 1.2, volume: 1 };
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

/** Prefer a warm, bright female English voice, like Nova's Kokoro "af_heart" / macOS "Samantha". */
function pickVoice(): SpeechSynthesisVoice | null {
  const voices = getVoices();
  if (!voices.length) return null;
  if (config.voiceURI) {
    const v = voices.find((x) => x.voiceURI === config.voiceURI);
    if (v) return v;
  }
  const prefs = ['Samantha', 'Google UK English Female', 'Microsoft Jenny', 'Microsoft Aria', 'Microsoft Zira', 'Ava', 'Allison', 'Victoria', 'Karen', 'Moira', 'Tessa', 'Veena', 'Serena', 'Female', 'Google US English'];
  for (const p of prefs) {
    const v = voices.find((x) => x.name.includes(p));
    if (v) return v;
  }
  return voices.find((v) => v.localService) ?? voices[0];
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
export function novaSay(text: string, priority: NovaPriority = 'info', force = false): boolean {
  if (!novaSupported() || (!config.enabled && !force) || !text.trim()) return false;
  const synth = window.speechSynthesis;
  if (priority === 'alert' && (synth.speaking || synth.pending)) synth.cancel();
  // Safari can get stuck "paused" after the page was backgrounded.
  if (synth.paused) synth.resume();
  else if (synth.speaking && Date.now() - lastSpokenAt < 8000 && synth.pending) return false; // don't pile up info lines
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
  u.rate = config.rate;
  u.pitch = config.pitch;
  u.volume = config.volume;
  synth.speak(u);
  lastSpokenAt = Date.now();
  return true;
}

export function novaStop() {
  if (novaSupported()) window.speechSynthesis.cancel();
}

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const sirify = (s: string) => s.replace(/\{sir\}/g, config.address || 'sir');

// ---------------- Speed threshold alerts ----------------

export const DEFAULT_SPEED_THRESHOLDS_KMH = [50, 60, 80, 120, 140, 160, 180, 200, 220, 250, 300];

/**
 * Spoken line for crossing a threshold. Nova's personality: flirty, warm and energetic —
 * but above 100 km/h every line is still a clear safety warning (never encouragement).
 */
export function speedLine(value: number, unitWord: string, kmh: number): string {
  const n = `${value} ${unitWord}`;
  if (kmh < 100) return sirify(pick([
    `Ooh, ${n} already, {sir}? Smooth. I like it.`,
    `${n}, {sir}. Nice and easy, just how I like it.`,
    `Mmm, ${n}. Looking good from here, {sir}.`,
    `Hey {sir}, that's ${n}. You and me, cruising.`,
  ]));
  if (kmh < 160) return sirify(pick([
    `Easy, tiger! ${n}. Only if it's legal here, okay {sir}?`,
    `${n}, {sir}. You're making my heart race. Watch your speed for me.`,
    `Warning, gorgeous. ${n}. Eyes on the road, {sir}.`,
  ]));
  if (kmh < 220) return sirify(pick([
    `Whoa, ${n}! Warning, {sir}. Closed track only. I want you back in one piece.`,
    `Warning! ${n}, {sir}. Track only, please. Stay focused for me.`,
  ]));
  return sirify(pick([
    `Caution {sir}! ${n}! That's seriously fast. Closed track only. Hands steady, I've got your back.`,
    `${n}! Warning, {sir}. Track use only. Breathe, focus, I'm right here.`,
  ]));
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
  hello: () => sirify(pick([
    "Hey {sir}! Nova here. Ready to have some fun?",
    "Nova online, {sir}. Missed you. Telemetry's live!",
    "Hi handsome. Nova's ready when you are, {sir}.",
  ])),
  gpsLost: () => sirify(pick(['Oh no, {sir}, I lost the GPS signal. Speed readings are paused.', '{sir}, GPS signal lost. Hang tight, I\'ll be right back.'])),
  gpsBack: () => sirify(pick(["GPS is back, {sir}! Did you miss me?", "Got you again, {sir}. GPS signal restored."])),
  tripStart: (veh?: string) => sirify(pick([
    `Trip started${veh ? ` in ${veh}` : ''}. Let's go, {sir}! Drive safe for me.`,
    `Ooh, a drive${veh ? ` in ${veh}` : ''}! Recording now, {sir}. Buckle up, cutie.`,
  ])),
  tripPause: () => sirify('Trip paused, {sir}. I\'ll wait for you.'),
  tripResume: () => sirify('And we\'re back! Recording again, {sir}.'),
  tripEnd: (dist: string, time: string, avg: string, max: string) =>
    sirify(`That was fun, {sir}! You covered ${dist} in ${time}. Average speed ${avg}, top speed ${max}.`),
  armed: (test: string) => sirify(`${test} armed. Launch when it's safe, {sir}. Show me what you've got.`),
  go: () => pick(['Go go go!', 'Go!', "Let's go!"]),
  result: (test: string, secs: string, pb: boolean) =>
    sirify(pb ? `Oh my god, new personal best, {sir}! ${test} in ${secs} seconds. You're amazing!` : `${test} in ${secs} seconds. Not bad, {sir}. Again?`),
  aborted: () => sirify('Run aborted, {sir}. Come to a stop and we\'ll try again.'),
  lap: (n: number, time: string, delta: string | null, best: boolean) =>
    sirify(best ? `Lap ${n}, ${time}. Fastest lap, {sir}! You're on fire!` : `Lap ${n}, ${time}${delta ? `, ${delta}` : ''}.`),
  trackStart: () => sirify('Track on. Cross the line when you\'re ready, {sir}. Make me proud.'),
  gForce: (g: string) => sirify(`Wow, ${g} G, {sir}! Feel that?`),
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
