/**
 * Nova chat: optional small talk through Groq (free API key, entered in Settings › Nova).
 *
 * Voice commands still run on the phone. Only what isn't a command goes to Groq, together with a few short
 * facts Nova remembers about the driver and the last few lines of the conversation. Memory lives on this phone
 * (IndexedDB settings table, so it is included in backups) and can be viewed or wiped in Settings.
 */
import { db } from '../database/db';
import type { NovaPersona } from '../types';

export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_MODELS = [
  { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B (best chat)' },
  { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B (fastest)' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' },
];
export const DEFAULT_GROQ_MODEL = GROQ_MODELS[0].id;

const MEMORY_KEY = 'novaMemory';
export const MAX_FACTS = 40;
const MAX_TURNS = 12; // last 6 exchanges
const TURN_TTL_MS = 30 * 60 * 1000; // a new conversation after 30 minutes of quiet

export interface ChatTurn { role: 'user' | 'assistant'; content: string; at: number }
export interface NovaMemory { facts: string[]; turns: ChatTurn[] }

const empty = (): NovaMemory => ({ facts: [], turns: [] });

// ---------- Memory store (with listeners so Settings updates live) ----------
let cache: NovaMemory | null = null;
const subs = new Set<() => void>();
export const onMemoryChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export async function loadMemory(): Promise<NovaMemory> {
  if (cache) return cache;
  try {
    const row = await db.settings.get(MEMORY_KEY);
    const v = row?.value as Partial<NovaMemory> | undefined;
    cache = { facts: Array.isArray(v?.facts) ? v.facts.filter((f) => typeof f === 'string') : [], turns: Array.isArray(v?.turns) ? v.turns : [] };
  } catch { cache = empty(); }
  return cache;
}

export async function saveMemory(m: NovaMemory): Promise<void> {
  cache = m;
  subs.forEach((f) => f());
  try { await db.settings.put({ key: MEMORY_KEY, value: m }); } catch { /* memory only */ }
}

export async function forgetFact(i: number) { const m = await loadMemory(); await saveMemory({ ...m, facts: m.facts.filter((_, j) => j !== i) }); }
export async function forgetAll() { await saveMemory(empty()); }
/** After a backup restore. */
export function dropMemoryCache() { cache = null; subs.forEach((f) => f()); }

/** Adds new facts and removes ones Nova was told to forget. Pure, unit-tested. */
export function mergeFacts(facts: string[], add: unknown, remove: unknown): string[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  const rm = (Array.isArray(remove) ? remove : []).filter((x): x is string => typeof x === 'string').map(norm).filter(Boolean);
  let out = facts.filter((f) => !rm.some((r) => norm(f).includes(r) || r.includes(norm(f))));
  for (const a of Array.isArray(add) ? add : []) {
    if (typeof a !== 'string') continue;
    const t = a.trim().slice(0, 160);
    if (!t || out.some((f) => norm(f) === norm(t))) continue;
    out.push(t);
  }
  if (out.length > MAX_FACTS) out = out.slice(out.length - MAX_FACTS); // oldest go first
  return out;
}

// ---------- Prompt ----------
export interface ChatContext {
  persona: NovaPersona;
  name: string;
  localTime: string;
  speed: string | null; // "62 km/h" while driving
  trip: string; // "recording", "paused", "none"
  car: string | null;
}

const STYLE: Record<NovaPersona, string> = {
  engineer: 'a warm, calm race engineer on the telemetry desk. Clear, friendly radio style.',
  flirty: 'playful, teasing and full of compliments, US English. Flirty but always clean and kind.',
  charming: 'British, charming and witty, a little flirty but professional. Says "darling" now and then.',
};

export function systemPrompt(c: ChatContext, facts: string[]): string {
  return [
    `You are Nova, the voice co-pilot in the CFD TRACKBERRY car telemetry app. Your character: ${STYLE[c.persona]}`,
    'Everything you say is read aloud by text-to-speech to someone who may be driving, so:',
    '- Reply in one to three short spoken sentences. No lists, markdown, emoji or URLs.',
    '- Be conversational and warm, ask a light follow-up question now and then, and use what you remember about them naturally (never recite it).',
    '- Never encourage speeding, racing on public roads, phone use while driving or anything illegal. Fast driving is for closed tracks only.',
    '- If they ask you to do something in the app, tell them the voice command, e.g. "start a trip", "start a test 0 to 100", "what\'s my best 0 to 100", "how fast am I going".',
    c.name ? `The driver's name is ${c.name}.` : '',
    `Now: ${c.localTime}. Trip: ${c.trip}.${c.speed ? ` Current speed: ${c.speed}.` : ''}${c.car ? ` Car: ${c.car}.` : ''}`,
    facts.length ? `What you remember about the driver:\n${facts.map((f) => `- ${f}`).join('\n')}` : 'You don\'t know much about the driver yet. Get to know them over time.',
    'Answer ONLY with a JSON object: {"reply": "what you say", "remember": ["new lasting facts about the driver worth remembering, e.g. their name, car, favourite music, home track, goals, family, likes; short third-person sentences; [] if none"], "forget": ["facts to remove because they changed or the driver asked you to forget them; [] if none"]}.',
    'Only remember things the driver actually told you, not guesses or trivial small talk.',
  ].filter(Boolean).join('\n');
}

/** Parses the model's JSON, tolerating stray text around it. Pure, unit-tested. */
export function parseReply(raw: string): { reply: string; remember: unknown; forget: unknown } | null {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (m) {
    try {
      const j = JSON.parse(m[0]) as { reply?: unknown; remember?: unknown; forget?: unknown };
      if (typeof j.reply === 'string' && j.reply.trim()) return { reply: clean(j.reply), remember: j.remember, forget: j.forget };
    } catch { /* fall through */ }
  }
  const t = clean(raw);
  return t && !t.startsWith('{') ? { reply: t, remember: [], forget: [] } : null;
}
const clean = (s: string) => s.replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);

export type ChatResult = { ok: true; reply: string } | { ok: false; reason: 'nokey' | 'offline' | 'badkey' | 'limit' | 'error' };

/** One exchange with Nova. Remembers the conversation and any new facts when `remember` is on. */
export async function novaChat(text: string, key: string, model: string, ctx: ChatContext, remember: boolean, signal?: AbortSignal): Promise<ChatResult> {
  if (!key.trim()) return { ok: false, reason: 'nokey' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
  const mem = await loadMemory();
  const now = Date.now();
  const turns = mem.turns.filter((t) => now - t.at < TURN_TTL_MS).slice(-MAX_TURNS);
  const messages = [
    { role: 'system', content: systemPrompt(ctx, remember ? mem.facts : []) },
    ...turns.map(({ role, content }) => ({ role, content })),
    { role: 'user', content: text },
  ];
  let res: Response;
  try {
    res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.trim()}` },
      body: JSON.stringify({ model: model || DEFAULT_GROQ_MODEL, messages, temperature: 0.8, max_tokens: 400, response_format: { type: 'json_object' } }),
      signal,
    });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: 'badkey' };
  if (res.status === 429) return { ok: false, reason: 'limit' };
  if (!res.ok) return { ok: false, reason: 'error' };
  let content = '';
  try { content = ((await res.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? ''; } catch { /* ignore */ }
  const p = parseReply(content);
  if (!p) return { ok: false, reason: 'error' };
  const nextTurns = [...turns, { role: 'user' as const, content: text, at: now }, { role: 'assistant' as const, content: p.reply, at: Date.now() }].slice(-MAX_TURNS);
  await saveMemory({ facts: remember ? mergeFacts(mem.facts, p.remember, p.forget) : mem.facts, turns: nextTurns });
  return { ok: true, reply: p.reply };
}

/** Quick key check for the Settings "Test key" button. */
export async function testGroqKey(key: string, model: string): Promise<{ ok: boolean; message: string }> {
  if (!key.trim()) return { ok: false, message: 'Enter a key first.' };
  try {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.trim()}` },
      body: JSON.stringify({ model: model || DEFAULT_GROQ_MODEL, messages: [{ role: 'user', content: 'Say OK.' }], max_tokens: 5 }),
    });
    if (res.ok) return { ok: true, message: 'Key works. Nova can chat.' };
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'Groq rejected this key. Check you copied all of it.' };
    if (res.status === 429) return { ok: false, message: 'Key works, but Groq\'s free limit is used up for now. Try again in a minute.' };
    if (res.status === 404) return { ok: false, message: 'Key works, but that model isn\'t available. Pick another model.' };
    return { ok: false, message: `Groq answered with error ${res.status}.` };
  } catch {
    return { ok: false, message: 'Couldn\'t reach Groq. Check your internet connection.' };
  }
}
