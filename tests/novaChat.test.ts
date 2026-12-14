import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetAll, loadMemory, mergeFacts, MAX_FACTS, novaChat, parseReply, systemPrompt, type ChatContext } from '../src/services/novaChat';

const ctx: ChatContext = { persona: 'charming', name: 'Ishaan', localTime: 'Monday 9:00 AM', speed: null, trip: 'not recording', car: 'My Baleno' };

describe('Nova chat helpers', () => {
  it('adds new facts without duplicates and forgets on request', () => {
    let f = mergeFacts([], ['Drives a Baleno.', 'Loves Coldplay.'], []);
    f = mergeFacts(f, ['drives a baleno', 'Home track is Buddh.'], []);
    expect(f).toEqual(['Drives a Baleno.', 'Loves Coldplay.', 'Home track is Buddh.']);
    expect(mergeFacts(f, [], ['Loves Coldplay'])).toEqual(['Drives a Baleno.', 'Home track is Buddh.']);
  });
  it('ignores junk and caps the list, dropping the oldest', () => {
    expect(mergeFacts(['a'], 'nope', null)).toEqual(['a']);
    const many = Array.from({ length: MAX_FACTS + 5 }, (_, i) => `Fact ${i}`);
    const out = mergeFacts([], many, []);
    expect(out.length).toBe(MAX_FACTS);
    expect(out[0]).toBe('Fact 5');
  });
  it('parses JSON replies, even wrapped in text, and plain text', () => {
    expect(parseReply('{"reply":"Morning, darling.","remember":["x"],"forget":[]}')?.reply).toBe('Morning, darling.');
    expect(parseReply('Sure! {"reply":"Hi **there**"}')?.reply).toBe('Hi there');
    expect(parseReply('Just text')?.reply).toBe('Just text');
    expect(parseReply('{"oops": 1}')).toBeNull();
  });
  it('puts name, memory and safety into the prompt', () => {
    const p = systemPrompt(ctx, ['Loves Coldplay.']);
    expect(p).toContain('Ishaan');
    expect(p).toContain('Loves Coldplay.');
    expect(p).toMatch(/Never encourage speeding/);
    expect(p).toContain('My Baleno');
  });
});

describe('novaChat', () => {
  beforeEach(async () => { await forgetAll(); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const reply = (content: string, status = 200) => vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status }));

  it('needs a key', async () => {
    expect(await novaChat('hi', '', '', ctx, true)).toEqual({ ok: false, reason: 'nokey' });
  });
  it('replies, remembers facts and keeps the conversation for the next turn', async () => {
    const f = reply('{"reply":"Coldplay, lovely choice.","remember":["Loves Coldplay."],"forget":[]}');
    vi.stubGlobal('fetch', f);
    const r = await novaChat('I love Coldplay', 'gsk_test', '', ctx, true);
    expect(r).toEqual({ ok: true, reply: 'Coldplay, lovely choice.' });
    const m = await loadMemory();
    expect(m.facts).toEqual(['Loves Coldplay.']);
    expect(m.turns.map((t) => t.role)).toEqual(['user', 'assistant']);
    await novaChat('What do I like?', 'gsk_test', '', ctx, true);
    const body = JSON.parse((f.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages[0].content).toContain('Loves Coldplay.');
    expect(body.messages.map((x: { role: string }) => x.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });
  it('does not save facts with Remember me off', async () => {
    vi.stubGlobal('fetch', reply('{"reply":"Noted.","remember":["Secret."]}'));
    await novaChat('remember this', 'gsk_test', '', ctx, false);
    expect((await loadMemory()).facts).toEqual([]);
  });
  it('reports a bad key and rate limits', async () => {
    vi.stubGlobal('fetch', reply('', 401));
    expect(await novaChat('hi', 'bad', '', ctx, true)).toEqual({ ok: false, reason: 'badkey' });
    vi.stubGlobal('fetch', reply('', 429));
    expect(await novaChat('hi', 'k', '', ctx, true)).toEqual({ ok: false, reason: 'limit' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    expect(await novaChat('hi', 'k', '', ctx, true)).toEqual({ ok: false, reason: 'offline' });
  });
});
