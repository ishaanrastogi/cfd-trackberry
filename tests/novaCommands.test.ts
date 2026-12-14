import { describe, expect, it } from 'vitest';
import { dayPart, findTest, parseCommand, parseTestSpec, splitWake, wordsToDigits, spokenTestName } from '../src/utils/novaCommands';
import { BUILT_IN_TESTS } from '../src/utils/performance';

describe('Nova wake words', () => {
  it.each(['Hey Nova start a trip', 'hello nova, start a trip', 'Hi Nova start a trip', 'yo nova start a trip', 'hey no va start a trip', 'Hey Nover start a trip'])('%s', (s) => {
    expect(splitWake(s)?.rest.toLowerCase()).toBe('start a trip');
  });
  it('ignores speech without the wake word', () => {
    expect(splitWake('start a trip')).toBeNull();
    expect(splitWake('Casanova is here')).toBeNull();
  });
  it('wake word alone leaves no command', () => { expect(splitWake('Hey Nova')?.rest).toBe(''); });
  it.each(['Good morning Nova, start a trip', 'good afternoon nova start a trip', 'Good evening, Nova. Start a trip', 'good-morning nover start a trip'])('%s', (s) => {
    const w = splitWake(s);
    expect(w?.rest.toLowerCase()).toBe('start a trip');
    expect(w?.greeting).toMatch(/morning|afternoon|evening/);
  });
  it('knows which greeting was said', () => {
    expect(splitWake('Good evening Nova')).toEqual({ rest: '', greeting: 'evening', short: false });
    expect(splitWake('Hey Nova')?.greeting).toBeNull();
  });
  it('short wake words only when switched on, and only at the start', () => {
    expect(splitWake('hey start a trip')).toBeNull();
    expect(splitWake('hey start a trip', true)).toEqual({ rest: 'start a trip', greeting: null, short: true });
    expect(splitWake('Hi, start a test 20 to 80', true)?.rest).toBe('start a test 20 to 80');
    expect(splitWake('Hello', true)?.rest).toBe('');
    expect(splitWake('Good morning', true)).toEqual({ rest: '', greeting: 'morning', short: true });
    expect(splitWake('I said hi to him', true)).toBeNull();
    expect(splitWake('history lesson', true)).toBeNull();
    expect(splitWake('Hi Nova start a trip', true)?.short).toBe(false);
  });
  it('part of the day on the phone clock', () => {
    const at = (h: number) => dayPart(new Date(2026, 11, 14, h, 30));
    expect([at(3), at(4), at(11), at(12), at(16), at(17), at(23)]).toEqual(['evening', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
  });
});

describe('Nova numbers', () => {
  it.each([
    ['zero to one hundred', '0 to 100'],
    ['twenty to eighty', '20 to 80'],
    ['zero two hundred', '0 to 100'],
    ['one hundred and twenty', '120'],
    ['a hundred to two hundred', '100 to 200'],
    ['sixty to a hundred', '60 to 100'],
  ])('%s', (a, b) => { expect(wordsToDigits(a)).toBe(b); });
});

describe('Nova commands', () => {
  const spec = (s: string) => { const c = parseCommand(s); return c.type === 'test' ? c.spec : undefined; };
  it.each([
    ['please start a test from 0-100kmph', 0, 100],
    ['start a test from 0 to 100 km/h', 0, 100],
    ['start a test 20 to 80', 20, 80],
    ['run twenty to eighty', 20, 80],
    ['test 60–100', 60, 100],
    ['do a 100 to 200 test', 100, 200],
  ])('%s', (s, from, to) => {
    const sp = spec(s);
    expect(sp && sp.kind === 'speed' && [sp.fromKmh, sp.toKmh]).toEqual([from, to]);
  });
  it('mph tests convert to km/h', () => {
    const sp = parseTestSpec('0 to 60 mph');
    expect(sp?.kind === 'speed' && sp.label).toBe('0–60 mph');
    expect(sp?.kind === 'speed' && sp.toKmh).toBeCloseTo(96.6, 1);
  });
  it('distance tests', () => {
    expect(parseTestSpec('quarter mile')).toMatchObject({ builtInId: 'quarter' });
    expect(parseTestSpec('an eighth mile run')).toMatchObject({ builtInId: 'eighth' });
    expect(parseTestSpec('400 metres')).toMatchObject({ kind: 'distance', distanceM: 400 });
  });
  it.each([
    ['start a trip', 'startTrip'], ["let's start the drive", 'startTrip'], ['start recording', 'startTrip'],
    ['stop the trip', 'stopTrip'], ['end trip', 'stopTrip'], ['pause the trip', 'pauseTrip'], ['resume trip', 'resumeTrip'],
    ['cancel', 'cancel'], ['stop the test', 'cancel'], ['abort the run', 'cancel'],
    ['recalibrate', 'recalibrate'], ['calibrate the sensors', 'recalibrate'],
    ["what's my best 0 to 100", 'best'], ['how fast am I going', 'speed'], ['what can you do', 'help'],
    ['arm the test', 'test'], ['make me a sandwich', 'unknown'],
  ])('%s -> %s', (s, type) => { expect(parseCommand(s).type).toBe(type); });
  it('a test without a range asks instead of arming the default', () => {
    const c = parseCommand('start a test');
    expect(c.type === 'test' && c.spec == null && !c.current).toBe(true);
    const a = parseCommand('arm the test again');
    expect(a.type === 'test' && a.current).toBe(true);
    expect(parseCommand('Nova start a trip').type).toBe('startTrip');
  });
  it('wake word with a pause or comma, and Nova alone at the start', () => {
    expect(splitWake('Hey, Nova. Start a test from 20 to 80')?.rest).toBe('Start a test from 20 to 80');
    expect(splitWake('Nova start a trip')?.rest).toBe('start a trip');
    expect(splitWake('hey noah start a trip')?.rest).toBe('start a trip');
  });
  it('best time keeps the test', () => {
    const c = parseCommand("what's my best zero to one hundred");
    expect(c.type === 'best' && c.spec && c.spec.kind === 'speed' && c.spec.toKmh).toBe(100);
  });
  it('finds built-in tests and reads names aloud', () => {
    expect(findTest(parseTestSpec('0 to 100')!, BUILT_IN_TESTS)?.id).toBe('0-100');
    expect(findTest(parseTestSpec('20 to 80')!, BUILT_IN_TESTS)).toBeNull();
    expect(spokenTestName('0–100 km/h')).toBe('0 to 100');
  });
});

describe('Nova characters', () => {
  it('each character has its own lines, accent and the same safety calls', async () => {
    const nova = await import('../src/services/nova');
    const out: Record<string, string> = {};
    for (const p of ['flirty', 'charming', 'engineer'] as const) {
      nova.setNovaConfig({ persona: p });
      out[p] = nova.novaLines.armed('0 to 100');
      expect(nova.speedLine(180, 'kilometres per hour', 180)).toMatch(/track/i);
      expect(nova.novaLines.listening().length).toBeGreaterThan(3);
    }
    expect(new Set(Object.values(out)).size).toBe(3);
    expect(out.charming).toMatch(/darling/);
    expect(out.flirty).toMatch(/babe/);
    nova.setNovaConfig({ persona: 'charming' });
    expect(nova.personaLang()).toBe('en-GB');
    nova.setNovaConfig({ persona: 'flirty' });
    expect(nova.personaLang()).toBe('en-US');
  });
});
