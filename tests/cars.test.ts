import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/database/db';
import { bestRuns, setCar } from '../src/database/repo';
import { byCar, carFor, carIdOf, carIds, carLabel, carsFromShared, needsCar, ofCar, tracksOfCar } from '../src/utils/cars';
import type { CrewCar } from '../src/utils/crew';
import type { TrackGroup } from '../src/utils/trackRecords';
import type { PerformanceRun, TrackSession } from '../src/types';

const A: CrewCar = { id: 'a', make: 'Suzuki', model: 'Baleno', build: 'stage2' };
const B: CrewCar = { id: 'b', make: 'BMW', model: 'M340i', build: 'stage1' };
const run = (id: string, elapsedS: number, car?: CrewCar, startedAt = 1000.4) =>
  ({ id, vehicleId: null, testId: '0-100', testName: '0–100 km/h', startedAt, notes: 'n', result: { completed: true, elapsedS, quality: { grade: 'good' } }, ...(car && { car }) }) as unknown as PerformanceRun;

describe('which car a run belongs to', () => {
  it('ignores cars with none saved, assumes the only one, and never guesses between two', () => {
    expect(carIdOf(run('1', 5), [])).toBeNull();
    expect(carIdOf(run('1', 5, B), [])).toBeNull();
    expect(carIdOf(run('1', 5), [A])).toBe('a');
    expect(carIdOf(run('1', 5), [A, B])).toBeNull();
    expect(carIdOf(run('1', 5, B), [A, B])).toBe('b');
    expect(carFor(run('1', 5), [A, B])).toBeNull();
    expect([needsCar(run('1', 5), [A]), needsCar(run('1', 5), [A, B]), needsCar(run('1', 5, A), [A, B])]).toEqual([false, true, false]);
  });
  it('keeps a personal best for each car, and across an upgrade', () => {
    const runs = [run('1', 6, A), run('2', 4, B), run('3', 5.5, { ...A, build: 'stage3' }), run('4', 3)];
    expect(bestRuns(ofCar(runs, [A, B], 'a'), '0-100').map((r) => r.id)).toEqual(['3', '1']);
    expect(bestRuns(ofCar(runs, [A, B], 'b'), '0-100')[0].id).toBe('2');
    expect(carIds(runs, [A, B])).toEqual(['a', 'b', null]);
  });
  it('names saved cars, cars since removed, and unknown ones', () => {
    const runs = [run('1', 6, B), run('2', 5)];
    expect(carIds(runs, [A])).toEqual(['a', 'b']);
    expect([carLabel('a', runs, [A]), carLabel('b', runs, [A]), carLabel(null, runs, [A])]).toEqual(['Suzuki Baleno', 'BMW M340i', 'No car chosen']);
  });
  it('shares each stage separately and leaves out runs with no known car', () => {
    const up = { ...A, build: 'stage3' as const };
    const g = byCar([run('4', 3), run('3', 5.5, up), run('1', 6, A), run('5', 7, A)], [A, B]);
    expect(g.map((x) => [x.car.build, x.items.map((r) => r.id)])).toEqual([['stage3', ['3']], ['stage2', ['1', '5']]]);
  });
  it('splits a track by car', () => {
    const lap = (timeS: number, car?: CrewCar) => ({ n: 1, timeS, at: 1, lenM: 900, sessionId: `s${timeS}`, car });
    const g = { key: 'k', name: 'Circuit', laps: [lap(60, B), lap(62, A)], sessionIds: ['s60', 's62'] } as unknown as TrackGroup;
    const mine = tracksOfCar([g], [A, B], 'a');
    expect(mine[0].laps[0].timeS).toBe(62);
    expect(mine[0].name).toBe('Circuit');
    expect(tracksOfCar([g], [A, B], null)).toEqual([]);
  });
  it('takes the car from times already shared, but never replaces one that was chosen', () => {
    const shared = [{ board: 'test-0-100', at: 1000, car: A }];
    expect(carsFromShared([run('1', 6), run('2', 6, B), run('3', 6, undefined, 2000)], shared)).toEqual([{ id: '1', car: A }]);
  });
});

describe('saving the car of older runs', () => {
  beforeEach(async () => { await db.runs.clear(); await db.trackSessions.clear(); });
  it('changes only the car, and only on the ones named', async () => {
    const old = [run('1', 6), run('2', 5)];
    await db.runs.bulkPut(old);
    const s = { id: 't', startedAt: 1, laps: [{ n: 1, timeS: 60 }], points: [{ t: 1 }] } as unknown as TrackSession;
    await db.trackSessions.put(s);
    await setCar([{ kind: 'run', id: '1' }, { kind: 'track', id: 't' }], A);
    expect(await db.runs.get('1')).toEqual({ ...old[0], car: A });
    expect(await db.runs.get('2')).toEqual(old[1]);
    expect(await db.trackSessions.get('t')).toEqual({ ...s, car: A });
  });
});
