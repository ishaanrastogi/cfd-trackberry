import { beforeEach, describe, expect, it } from 'vitest';
import { countTry, LOCKOUT_MS, lockoutLeft, resetTries } from '../src/lock/tries';

const T = 1_800_000_000_000;

describe('wrong passcode limit', () => {
  beforeEach(resetTries);

  it('locks for 30 minutes on the 4th try, then gives 4 new tries', () => {
    expect([countTry(T), countTry(T), countTry(T)]).toEqual([3, 2, 1]);
    expect(lockoutLeft(T)).toBe(0);
    expect(countTry(T)).toBe(0);
    expect(lockoutLeft(T)).toBe(30 * 60 * 1000);
    expect(lockoutLeft(T + LOCKOUT_MS - 1)).toBe(1);
    expect(lockoutLeft(T + LOCKOUT_MS)).toBe(0);
    expect(countTry(T + LOCKOUT_MS)).toBe(3);
  });

  it('starts over after the right passcode', () => {
    countTry(T); countTry(T); countTry(T);
    resetTries();
    expect(countTry(T)).toBe(3);
  });

  it('never waits longer than 30 minutes if the clock moves back', () => {
    for (let i = 0; i < 4; i++) countTry(T);
    expect(lockoutLeft(T - 5 * LOCKOUT_MS)).toBe(LOCKOUT_MS);
  });
});
