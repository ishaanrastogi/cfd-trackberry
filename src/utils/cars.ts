/**
 * Which car a run or track session was driven in. Each one keeps its own copy of the car, so a later upgrade or a
 * removed car doesn't change old results. Runs from before the app asked have none.
 */
import type { PerformanceRun } from '../types';
import { buildLabel, carName, drivenAt, testBoard, type CrewCar, type CrewResult } from './crew';
import type { TrackGroup } from './trackRecords';

export interface HasCar { car?: CrewCar }

/** With one saved car everything without a car is that car's. With none, cars are ignored; with more, it stays unknown (null). */
export function carIdOf(x: HasCar, cars: CrewCar[]): string | null {
  if (!cars.length) return null;
  return x.car?.id ?? (cars.length === 1 ? cars[0].id : null);
}
export const ofCar = <T extends HasCar>(items: T[], cars: CrewCar[], id: string | null) => items.filter((x) => carIdOf(x, cars) === id);
/** The car to put on the leaderboard: the run's own, or the only saved one. */
export const carFor = (x: HasCar, cars: CrewCar[]): CrewCar | null => x.car ?? (cars.length === 1 ? cars[0] : null);
export const needsCar = (x: HasCar, cars: CrewCar[]) => cars.length > 1 && !x.car;

/** Every car these were driven in: saved cars first, then cars since removed, then unknown. */
export function carIds(items: HasCar[], cars: CrewCar[]): (string | null)[] {
  const used = [...new Set(items.map((x) => carIdOf(x, cars)))];
  const place = (id: string | null) => (id === null ? 1e6 : (cars.findIndex((c) => c.id === id) + 1 || 1e5));
  return used.sort((a, b) => place(a) - place(b));
}
export function carLabel(id: string | null, items: HasCar[], cars: CrewCar[]): string {
  const c = cars.find((x) => x.id === id) ?? items.find((x) => x.car?.id === id)?.car;
  return c ? carName(c) : 'No car chosen';
}
export const carWithBuild = (c: CrewCar) => `${carName(c)} · ${buildLabel(c.build)}`;
/** The same car at the same stage: one row each on the leaderboard. */
export const carBuildKey = (c: CrewCar) => `${c.id}_${c.build}`;

/** Splits results (fastest first) into one list per car and stage. Those with no known car are left out. */
export function byCar<T extends HasCar>(items: T[], cars: CrewCar[]): { car: CrewCar; items: T[] }[] {
  const out = new Map<string, { car: CrewCar; items: T[] }>();
  for (const x of items) {
    const car = carFor(x, cars);
    if (!car) continue;
    const g = out.get(carBuildKey(car));
    if (g) g.items.push(x); else out.set(carBuildKey(car), { car, items: [x] });
  }
  return [...out.values()];
}

/** The same tracks with only one car's laps, so the first lap of each is that car's personal best. */
export function tracksOfCar(groups: TrackGroup[], cars: CrewCar[], id: string | null): TrackGroup[] {
  return groups.map((g) => ({ ...g, laps: ofCar(g.laps, cars, id) })).filter((g) => g.laps.length);
}

/** Runs shared before the app asked for a car: the member already said which car it was when sharing. */
export function carsFromShared(runs: PerformanceRun[], shared: Pick<CrewResult, 'board' | 'at' | 'car'>[]): { id: string; car: CrewCar }[] {
  const at = new Map(shared.map((r) => [`${r.board}@${r.at}`, r.car]));
  return runs.flatMap((r) => {
    const car = r.car ? undefined : at.get(`${testBoard(r.testId)}@${drivenAt(r.startedAt)}`);
    return car ? [{ id: r.id, car }] : [];
  });
}
