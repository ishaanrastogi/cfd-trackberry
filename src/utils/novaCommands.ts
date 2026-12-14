/**
 * Nova voice commands: turns what the speech recogniser heard into an action. Pure logic, unit-tested.
 * Works on the phone (no internet or AI service needed).
 */
import { BUILT_IN_TESTS, FT, MILE } from './performance';
import type { TestDefinition } from '../types';

export type TestSpec =
  | { kind: 'speed'; fromKmh: number; toKmh: number; label: string }
  | { kind: 'distance'; distanceM: number; label: string; builtInId?: string };

export type NovaCommand =
  | { type: 'startTrip' }
  | { type: 'stopTrip' }
  | { type: 'pauseTrip' }
  | { type: 'resumeTrip' }
  | { type: 'test'; spec: TestSpec | null; current?: boolean } // no spec: ask, unless they said "arm it" / "current test"
  | { type: 'cancel' }
  | { type: 'recalibrate' }
  | { type: 'best'; spec: TestSpec | null }
  | { type: 'speed' }
  | { type: 'help' }
  | { type: 'unknown'; text: string };

export type DayPart = 'morning' | 'afternoon' | 'evening';

/**
 * Wake phrases:
 * - "Hey / Hello / Hi / Yo NOVA" (plus common mishearings of "Nova"), or "Nova" at the start.
 * - "Good morning / good afternoon / good evening NOVA".
 * - Short form (optional): just "Hey", "Hi", "Hello" or "Good morning / afternoon / evening" at the very start.
 */
const GREET = String.raw`good[\s-]*(morning|afternoon|evening|night|day)`;
export const WAKE_RE = new RegExp(String.raw`(?:\b(?:hey|hello|hi|yo|hiya|ok|okay)[\s,.!]+nova\b|\b${GREET}[\s,.!]+nova\b|^nova\b)[\s,.!?]*`, 'i');
/** Short wake words, only at the start of what was heard so chatter mid-sentence doesn't wake Nova. */
export const SHORT_WAKE_RE = new RegExp(String.raw`^(?:(?:hey|hello|hi|hiya)\b|${GREET}\b)[\s,.!?]*`, 'i');

/** Recognisers often hear "Nova" as something close. */
export function normaliseHeard(text: string): string {
  return text
    .replace(/\b(?:no va|nover|novah|novak|noba|nava|nolva|noah|novia|nofa|nuova|nova's)\b/gi, 'nova')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface WakeHit {
  /** What was said after the wake phrase. */
  rest: string;
  /** "Good morning / afternoon / evening" that was said, if any ("good night" and "good day" count too). */
  greeting: DayPart | 'night' | 'day' | null;
  /** True when it was the short form (no "Nova"). */
  short: boolean;
}

/**
 * Splits "hey nova start a trip" into wake + rest. Returns null when there is no wake phrase.
 * With short = true, a bare "Hey / Hi / Hello / Good morning" at the start also counts.
 */
export function splitWake(text: string, short = false): WakeHit | null {
  const t = normaliseHeard(text);
  let m = WAKE_RE.exec(t);
  let isShort = false;
  if (!m && short) { m = SHORT_WAKE_RE.exec(t); isShort = !!m; }
  if (!m) return null;
  const g = /good[\s-]*(morning|afternoon|evening|night|day)/i.exec(m[0]);
  return { rest: t.slice(m.index + m[0].length).trim(), greeting: g ? (g[1].toLowerCase() as WakeHit['greeting']) : null, short: isShort };
}

/** Part of the day on this phone's clock (its own time zone, e.g. IST in India). Evening from 5 PM to 4 AM. */
export function dayPart(now: Date = new Date()): DayPart {
  const h = now.getHours();
  if (h >= 4 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  return 'evening';
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "zero to one hundred and twenty" -> "0 to 120". Leaves "to"/"two" ambiguity to the range matcher. */
export function wordsToDigits(text: string): string {
  const words = text.toLowerCase().replace(/[,]/g, ' ').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur: number | null = null;
  let lastWasNumberWord = false;
  const flush = () => { if (cur != null) out.push(String(cur)); cur = null; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1] ?? '';
    const nextIsNumber = next in UNITS || next in TENS || next === 'hundred' || /^\d/.test(next);
    if (w in UNITS) {
      // "two" between two numbers is the recogniser mishearing "to": "zero two hundred" = 0 to 100.
      if (w === 'two' && cur != null && nextIsNumber) { flush(); out.push('to'); lastWasNumberWord = false; continue; }
      cur = (cur ?? 0) + UNITS[w];
      lastWasNumberWord = true;
    } else if (w in TENS) {
      if (cur != null && cur % 100 !== 0) flush();
      cur = (cur ?? 0) + TENS[w];
      lastWasNumberWord = true;
    } else if (w === 'hundred') {
      cur = (cur == null || cur === 0 ? 1 : cur) * 100;
      lastWasNumberWord = true;
    } else if (w === 'a' && words[i + 1] === 'hundred') {
      continue;
    } else if (w === 'and' && lastWasNumberWord && cur != null && cur % 100 === 0 && cur > 0 && (words[i + 1] in UNITS || words[i + 1] in TENS)) {
      continue; // "one hundred and twenty"
    } else {
      flush();
      out.push(w);
      lastWasNumberWord = false;
    }
  }
  flush();
  return out.join(' ');
}

const RANGE_RE = /(\d{1,3})\s*(?:-|–|—|to|two|too|till|until|through|thru|and)\s*(\d{1,3})(?!\d)/;

/** Finds a test in what was said: "0 to 100", "20-80 kmph", "60 to 100 mph", "quarter mile", "400 metres". */
export function parseTestSpec(text: string): TestSpec | null {
  const t = wordsToDigits(text);
  if (/\bquarter\b|1\/4\s*mile/.test(t)) return { kind: 'distance', distanceM: MILE / 4, label: '1/4 mile', builtInId: 'quarter' };
  if (/\beighth\b|1\/8\s*mile/.test(t)) return { kind: 'distance', distanceM: MILE / 8, label: '1/8 mile', builtInId: 'eighth' };
  if (/\bhalf\s*(?:a\s*)?mile\b|1\/2\s*mile/.test(t)) return { kind: 'distance', distanceM: MILE / 2, label: '1/2 mile' };
  const mph = /\b(mph|miles? (?:an|per) hour)\b/.test(t);
  const r = RANGE_RE.exec(t);
  if (r) {
    const a = Number(r[1]), b = Number(r[2]);
    if (b > a && b <= 400) {
      if (mph) return { kind: 'speed', fromKmh: round1(a * 1.609344), toKmh: round1(b * 1.609344), label: `${a}–${b} mph` };
      return { kind: 'speed', fromKmh: a, toKmh: b, label: `${a}–${b} km/h` };
    }
  }
  const d = /(\d{2,4})\s*(m|metres?|meters?|feet|foot|ft)\b/.exec(t);
  if (d) {
    const n = Number(d[1]);
    const ft = /^f/.test(d[2]);
    const m = ft ? n * FT : n;
    if (m > 0 && m <= 5000) return { kind: 'distance', distanceM: m, label: `${n} ${ft ? 'ft' : 'm'}` };
  }
  return null;
}
const round1 = (x: number) => Math.round(x * 10) / 10;

/** What the driver asked for. */
export function parseCommand(raw: string): NovaCommand {
  const t = wordsToDigits(normaliseHeard(raw)).toLowerCase().replace(/[?!.]/g, '');
  if (!t) return { type: 'unknown', text: raw };
  if (/\b(help|what can you do|what do you do|commands)\b/.test(t)) return { type: 'help' };
  if (/\b(re ?calibrat\w*|calibrat\w*)\b/.test(t)) return { type: 'recalibrate' };
  if (/\b(cancel|abort|disarm|never ?mind)\b/.test(t) || /\b(stop|end)\b.*\b(test|run|timing)\b/.test(t)) return { type: 'cancel' };
  if (/\b(best|pb|personal best|record|fastest)\b/.test(t)) return { type: 'best', spec: parseTestSpec(t) };
  if (/\b(how fast|what'?s my speed|current speed|my speed|speed check)\b/.test(t)) return { type: 'speed' };
  const trip = /\b(trip|drive|journey|recording|record)\b/.test(t);
  if (trip && /\b(stop|end|finish|done)\b/.test(t)) return { type: 'stopTrip' };
  if (trip && /\b(pause|hold)\b/.test(t)) return { type: 'pauseTrip' };
  if (trip && /\b(resume|continue|unpause)\b/.test(t)) return { type: 'resumeTrip' };
  const spec = parseTestSpec(t);
  if (spec || /\b(test|launch|arm)\b/.test(t)) return { type: 'test', spec, current: !spec && /\b(arm it|arm the test|this test|current|selected|same test|again)\b/.test(t) };
  if (trip && /\b(start|begin|new|go|let'?s)\b/.test(t)) return { type: 'startTrip' };
  if (/^(pause)$/.test(t)) return { type: 'pauseTrip' };
  if (/^(resume)$/.test(t)) return { type: 'resumeTrip' };
  return { type: 'unknown', text: raw };
}

/** A built-in or saved custom test matching the spec, if there is one. */
export function findTest(spec: TestSpec, tests: TestDefinition[]): TestDefinition | null {
  if (spec.kind === 'distance') {
    if (spec.builtInId) return BUILT_IN_TESTS.find((t) => t.id === spec.builtInId) ?? null;
    return tests.find((t) => t.kind === 'distance' && Math.abs((t.distanceM ?? 0) - spec.distanceM) < 0.5) ?? null;
  }
  return tests.find((t) => t.kind === 'speed' && Math.abs((t.fromKmh ?? 0) - spec.fromKmh) < 0.05 && Math.abs((t.toKmh ?? 0) - spec.toKmh) < 0.05) ?? null;
}

/** New custom test for a spec that doesn't exist yet. */
export function testFromSpec(spec: TestSpec, id: string): TestDefinition {
  return spec.kind === 'speed'
    ? { id, name: spec.label, kind: 'speed', fromKmh: spec.fromKmh, toKmh: spec.toKmh, builtIn: false }
    : { id, name: spec.label, kind: 'distance', distanceM: spec.distanceM, builtIn: false };
}

/** "0–100 km/h" -> "0 to 100" for speaking. */
export const spokenTestName = (name: string) => name.replace(/[–-]/g, ' to ').replace(/\s*km\/h/, '').replace(/\s*mph/, ' miles per hour');
