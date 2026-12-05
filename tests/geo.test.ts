import { describe, expect, it } from 'vitest';
import { angleDiff, bearing, destination, haversine, isValidCoord } from '../src/utils/geo';
import { msToKmh, kmhToMs, msToMph, distanceFromM, speedFromMs } from '../src/utils/units';

describe('geo', () => {
  it('haversine: London to Paris ≈ 343.5 km', () => {
    const d = haversine(51.5074, -0.1278, 48.8566, 2.3522);
    expect(d / 1000).toBeGreaterThan(342);
    expect(d / 1000).toBeLessThan(345);
  });
  it('haversine: 1 degree latitude ≈ 111.2 km', () => {
    expect(haversine(0, 0, 1, 0)).toBeCloseTo(111195, -2);
  });
  it('destination round-trips with haversine and bearing', () => {
    const [lat, lon] = destination(12.97, 77.59, 45, 402.336);
    expect(haversine(12.97, 77.59, lat, lon)).toBeCloseTo(402.336, 2);
    expect(bearing(12.97, 77.59, lat, lon)).toBeCloseTo(45, 1);
  });
  it('rejects invalid coordinates', () => {
    expect(isValidCoord(NaN, 0)).toBe(false);
    expect(isValidCoord(91, 0)).toBe(false);
    expect(isValidCoord(0, 0)).toBe(false);
    expect(isValidCoord(12.9, 77.5)).toBe(true);
  });
  it('angleDiff wraps', () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
  });
});

describe('units', () => {
  it('converts m/s to km/h exactly', () => {
    expect(msToKmh(27.7777778)).toBeCloseTo(100, 5);
    expect(kmhToMs(100)).toBeCloseTo(27.7778, 4);
    expect(msToMph(26.8224)).toBeCloseTo(60, 3);
    expect(speedFromMs(10, 'kmh')).toBeCloseTo(36, 6);
  });
  it('converts distance', () => {
    expect(distanceFromM(1609.344, 'mi')).toBeCloseTo(1, 6);
    expect(distanceFromM(2500, 'km')).toBe(2.5);
  });
});
