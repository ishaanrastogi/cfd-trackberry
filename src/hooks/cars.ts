import { useState } from 'react';
import { useCrew } from './crew';
import { safeLocal } from '../utils/safeStorage';
import type { CrewCar } from '../utils/crew';

const KEY = 'trackberry.car.last';
const NONE: CrewCar[] = [];

/** The car picked last, or the first saved one. Null when no car is saved. */
export const lastCar = (cars: CrewCar[]): CrewCar | null => cars.find((c) => c.id === safeLocal.getItem(KEY)) ?? cars[0] ?? null;

/** The member's saved cars and the one in use. `ask` is true when a test or track session must ask first. */
export function useCars() {
  const cars = useCrew().profile?.cars ?? NONE;
  const [, bump] = useState(0);
  return {
    cars, car: lastCar(cars), ask: cars.length > 1,
    choose: (c: CrewCar) => { safeLocal.setItem(KEY, c.id); bump((n) => n + 1); },
  };
}
