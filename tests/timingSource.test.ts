import { describe, expect, it } from 'vitest';
import type { RunResult } from '../src/types';
import { timingSource } from '../src/utils/fusedRun';

const run = (fusion?: RunResult['fusion']) => ({ fusion }) as RunResult;
const none = { startShiftS: null, endShiftS: null, gpsElapsedS: null };

describe('timing source on the share card', () => {
  it('names the motion sensor when it helped time the run', () => {
    expect(timingSource(run({ ...none, mode: 'fused' }))).toBe('Phone GPS+IMU Sensor');
    expect(timingSource(run({ ...none, startShiftS: 0.1 }))).toBe('Phone GPS+IMU Sensor');
  });
  it('says GPS only when it did not', () => {
    expect(timingSource(run())).toBe('Phone GPS');
    expect(timingSource(run({ ...none, mode: 'interpolated' }))).toBe('Phone GPS');
  });
});
