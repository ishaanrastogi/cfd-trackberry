import { describe, expect, it } from 'vitest';
import { GpsProcessor, signalQuality } from '../src/utils/gpsProcessor';
import { emaStep } from '../src/utils/filters';
import { constantAccelFixes } from './fixtures';
import type { RawFix } from '../src/types';

const base = (o: Partial<RawFix> = {}): RawFix => ({ t: 1000, lat: 51.5, lon: -0.12, accuracy: 4, altitude: null, speed: 0, heading: null, ...o });

describe('GpsProcessor', () => {
  it('keeps raw device speed untouched and separately filters display speed', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 30, smoothing: 'balanced' });
    const fixes = constantAccelFixes({ hz: 10, accel: 3, preRoll: 1, duration: 5 });
    let last;
    for (const f of fixes) {
      const r = p.process(f);
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.sample.rawSpeed).toBe(f.speed);
        expect(r.sample.speed).toBe(f.speed);
        last = r.sample;
      }
    }
    // Filtered lags raw while accelerating.
    expect(last!.filteredSpeed).toBeLessThan(last!.speed);
    expect(last!.filteredSpeed).toBeGreaterThan(last!.speed * 0.8);
  });

  it('derives speed from positions when device speed is missing', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 30, smoothing: 'responsive' });
    const fixes = constantAccelFixes({ hz: 1, accel: 0, preRoll: 0, duration: 6, startSpeed: 20, noDeviceSpeed: true });
    const samples = fixes.map((f) => p.process(f)).filter((r) => r.accepted).map((r) => (r as { sample: import('../src/types').GpsSample }).sample);
    const last = samples[samples.length - 1];
    expect(last.speedSource).toBe('derived');
    expect(last.rawSpeed).toBeNull();
    expect(last.speed).toBeCloseTo(20, 1);
  });

  it('accumulates distance accurately', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 30, smoothing: 'balanced' });
    const fixes = constantAccelFixes({ hz: 5, accel: 0, preRoll: 0, duration: 20, startSpeed: 25 });
    let dist = 0;
    for (const f of fixes) { const r = p.process(f); if (r.accepted) dist += r.sample.segmentDistance; }
    expect(dist).toBeCloseTo(500, 0);
  });

  it('ignores stationary jitter for distance', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 30, smoothing: 'balanced' });
    let dist = 0;
    for (let i = 0; i < 30; i++) {
      const r = p.process(base({ t: 1000 + i * 1000, lat: 51.5 + (i % 2 ? 0.00002 : -0.00002), accuracy: 8, speed: 0 }));
      if (r.accepted) dist += r.sample.segmentDistance;
    }
    expect(dist).toBe(0);
  });

  it('rejects invalid, inaccurate, duplicate and jump fixes', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 20, smoothing: 'balanced' });
    expect(p.process(base({ lat: NaN })).accepted).toBe(false);
    expect(p.process(base({ accuracy: 50 })).accepted).toBe(false);
    expect(p.process(base({ t: 1000 })).accepted).toBe(true);
    expect(p.process(base({ t: 1000 })).accepted).toBe(false); // duplicate
    expect(p.process(base({ t: 900 })).accepted).toBe(false); // out of order
    // 1 km jump in 1 s = 3600 km/h -> rejected
    const r = p.process(base({ t: 2000, lat: 51.509 }));
    expect(r.accepted).toBe(false);
  });

  it('re-anchors after repeated jumps (recovery)', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 20, smoothing: 'balanced' });
    p.process(base({ t: 1000 }));
    expect(p.process(base({ t: 2000, lat: 51.6 })).accepted).toBe(false);
    expect(p.process(base({ t: 3000, lat: 51.6 })).accepted).toBe(false);
    expect(p.process(base({ t: 4000, lat: 51.6 })).accepted).toBe(true);
  });

  it('flags samples after a signal gap and resets the filter', () => {
    const p = new GpsProcessor({ accuracyThresholdM: 20, smoothing: 'extra' });
    const fixes = constantAccelFixes({ hz: 2, accel: 0, preRoll: 0, duration: 20, startSpeed: 15, dropout: [5, 12] });
    const samples = fixes.map((f) => p.process(f)).filter((r) => r.accepted).map((r) => (r as { sample: import('../src/types').GpsSample }).sample);
    const gapSample = samples.find((s) => s.afterGap);
    expect(gapSample).toBeDefined();
    expect(gapSample!.dt).toBeCloseTo(7.5, 1); // last fix at 4.5 s, next at 12 s
    expect(gapSample!.filteredSpeed).toBe(gapSample!.speed);
  });

  it('signal quality buckets', () => {
    expect(signalQuality(3)).toBe('excellent');
    expect(signalQuality(8)).toBe('good');
    expect(signalQuality(20)).toBe('fair');
    expect(signalQuality(60)).toBe('poor');
    expect(signalQuality(null)).toBe('none');
  });
});

describe('emaStep', () => {
  it('is time-aware', () => {
    const a = emaStep(0, 10, 0.1, 1);
    const b = emaStep(0, 10, 1, 1);
    expect(a).toBeLessThan(b);
    expect(b).toBeCloseTo(10 * (1 - Math.exp(-1)), 6);
    expect(emaStep(null, 7, 0.1, 1)).toBe(7);
    expect(emaStep(3, 7, 10, 1)).toBe(7);
  });
});
