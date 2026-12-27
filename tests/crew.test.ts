import { describe, expect, it } from 'vitest';
import { CREW } from '../src/services/config';
import rules from '../firestore.rules?raw';
import { BUILDS, carFromForm, cleanInvite, judgeRun, lapQuality, lapsOnTrack, matchCrewTrack, newInviteCode, pickBest, rankResults, resultId, showInvite, slopeMeasured, usernameProblem, type CrewResult, type CrewTrack } from '../src/utils/crew';
import type { PerformanceRun, QualityGrade } from '../src/types';
import type { TrackGroup } from '../src/utils/trackRecords';

const car = { id: 'c1', make: 'BMW', model: 'M340i', build: 'stage1' as const };
const res = (over: Partial<CrewResult>): CrewResult => ({ uid: 'u', username: 'U', board: 'test-0-100', timeS: 5, at: 1, quality: 'good', uncertaintyS: null, slopePct: null, car, closedVenue: true, sharedAt: 1, ...over });
const run = (elapsedS: number | null, grade: QualityGrade = 'good', completed = true) => ({ startedAt: 7, result: { completed, elapsedS, quality: { grade } } }) as unknown as PerformanceRun;

describe('ranking', () => {
  it('orders by time, with gaps to first and shared ranks for equal times', () => {
    const r = rankResults([res({ uid: 'c', timeS: 6 }), res({ uid: 'b', timeS: 5.001, at: 2 }), res({ uid: 'a', timeS: 5.002, at: 1 }), res({ uid: 'd', timeS: 4.5 })]);
    expect(r.map((x) => [x.uid, x.rank])).toEqual([['d', 1], ['b', 2], ['a', 2], ['c', 4]]);
    expect(r[3].gapS).toBeCloseTo(1.5);
  });
  it('re-ranks within one build', () => {
    const r = rankResults([res({ uid: 'fast' }), res({ uid: 'stock', timeS: 9, car: { ...car, build: 'stock' } })], 'stock');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ uid: 'stock', rank: 1, gapS: 0 });
  });
  it('keeps a stage 1 time when the same car becomes stage 2', () => {
    expect(resultId(res({}))).not.toBe(resultId(res({ car: { ...car, build: 'stage2' } })));
  });
});

describe('what may be ranked', () => {
  it('needs a finished run, decent GPS and no downhill', () => {
    expect(judgeRun(run(5), 0.4)).toMatchObject({ ok: true, entry: { timeS: 5, at: 7, slopePct: 0.4 } });
    expect([0, null, 0.4, -0.3].map(slopeMeasured)).toEqual([false, false, true, true]); // 0 = shared with a stuck height
    expect(judgeRun(run(5), null)).toMatchObject({ ok: true, entry: { slopePct: null } });
    // Real runs start between two GPS points. The database refuses a fraction of a millisecond.
    expect(judgeRun({ ...run(5), startedAt: 1766500000000.37 }, null)).toMatchObject({ entry: { at: 1766500000000 } });
    expect(judgeRun(run(5), -1.5)).toEqual({ ok: false, reason: 'downhill' });
    expect(judgeRun(run(5, 'poor'), 0)).toEqual({ ok: false, reason: 'weak GPS' });
    expect(judgeRun(run(null, 'good', false), 0).ok).toBe(false);
  });
  it('takes the fastest run that counts and says why a quicker one was skipped', async () => {
    const best = await pickBest([run(4, 'poor'), run(5), run(6)], (r) => judgeRun(r, null));
    expect(best).toMatchObject({ entry: { timeS: 5 }, skipped: 'weak GPS' });
    expect(await pickBest([], () => ({ ok: false, reason: '' }))).toEqual({ entry: null, skipped: null });
  });
  it('grades laps from their GPS points', () => {
    const lap = { startT: 0, endT: 10_000 };
    const pts = (accuracy: number, step = 1000) => Array.from({ length: 10_000 / step + 1 }, (_, i) => ({ t: i * step, lat: 0, lon: 0, speed: 1, accuracy }));
    expect(lapQuality({ points: pts(5) }, lap)).toBe('good');
    expect(lapQuality({ points: pts(15) }, lap)).toBe('fair');
    expect(lapQuality({ points: pts(40) }, lap)).toBe('poor');
    expect(lapQuality({ points: pts(5).filter((p) => p.t < 3000 || p.t > 8500) }, lap)).toBe('poor');
  });
});

describe('approved tracks', () => {
  const gate = { lat: 12.9, lon: 80.1, heading: 90, widthM: 20 };
  const track: CrewTrack = { id: 'T', name: 'Circuit', gate, finish: null, lenM: 3700 };
  const group = (over: Partial<TrackGroup>): TrackGroup => ({ key: 'k', name: '', gate, finish: null, lenM: 3690, sessionIds: [], lastAt: 0, laps: [], ...over });
  it('matches the same line and length only', () => {
    expect(matchCrewTrack([track], group({}))).toBe(track);
    expect(matchCrewTrack([track], group({ lenM: 2000 }))).toBeNull();
    expect(matchCrewTrack([track], group({ gate: { ...gate, lat: 12.95 } }))).toBeNull();
  });
  it('merges laps from matching groups, fastest first', () => {
    const lap = (timeS: number) => ({ n: 1, timeS, at: 0, lenM: 3700, sessionId: 's' });
    expect(lapsOnTrack([group({ laps: [lap(100)] }), group({ laps: [lap(95)] }), group({ lenM: 900, laps: [lap(20)] })], track).map((l) => l.timeS)).toEqual([95, 100]);
  });
});

describe('forms', () => {
  it('reads invites however they are typed', () => {
    const code = newInviteCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
    expect(cleanInvite(` ${showInvite(code).toLowerCase()} `)).toBe(code);
  });
  it('checks usernames', () => {
    expect(usernameProblem('Ishaan_7')).toBeNull();
    for (const bad of ['ab', 'has space', 'a'.repeat(17), 'émile']) expect(usernameProblem(bad)).not.toBeNull();
  });
  it('requires make, model and build; the rest is optional but must be a number', () => {
    const f = { id: 'c', make: ' VW ', model: 'Golf R', build: 'stage2' as const, bhp: '', torqueNm: '480,5', weightKg: '' };
    expect(carFromForm(f)).toEqual({ car: { id: 'c', make: 'VW', model: 'Golf R', build: 'stage2', torqueNm: 480.5 } });
    expect('problem' in carFromForm({ ...f, build: '' })).toBe(true);
    expect('problem' in carFromForm({ ...f, make: ' ' })).toBe(true);
    expect('problem' in carFromForm({ ...f, bhp: 'lots' })).toBe(true);
  });
});

it('the app and the database rules accept the same builds', () => {
  const listed = rules.match(/c\.build in \[([^\]]+)\]/)![1].match(/\w+/g);
  expect(listed).toEqual(BUILDS.map((b) => b.value));
});
it('the app and the database rules name the same owner', () => {
  expect(CREW!.ownerUid).toMatch(/^[A-Za-z0-9]{28}$/);
  expect(rules).toContain(`uid() == '${CREW!.ownerUid}'`);
});
