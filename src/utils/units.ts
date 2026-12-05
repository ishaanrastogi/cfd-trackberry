import type { DistanceUnit, SpeedUnit } from '../types';

export const MS_TO_KMH = 3.6;
export const KMH_TO_MPH = 0.621371192;
export const M_PER_MILE = 1609.344;

export const msToKmh = (ms: number) => ms * MS_TO_KMH;
export const kmhToMs = (kmh: number) => kmh / MS_TO_KMH;
export const msToMph = (ms: number) => ms * MS_TO_KMH * KMH_TO_MPH;

export function speedFromMs(ms: number, unit: SpeedUnit): number {
  return unit === 'mph' ? msToMph(ms) : msToKmh(ms);
}
export function speedFromKmh(kmh: number, unit: SpeedUnit): number {
  return unit === 'mph' ? kmh * KMH_TO_MPH : kmh;
}
export const speedLabel = (unit: SpeedUnit) => (unit === 'mph' ? 'mph' : 'km/h');

export function distanceFromM(m: number, unit: DistanceUnit): number {
  return unit === 'mi' ? m / M_PER_MILE : m / 1000;
}
export const distanceLabel = (unit: DistanceUnit) => (unit === 'mi' ? 'mi' : 'km');

/** Acceleration m/s² to g. */
export const ms2ToG = (a: number) => a / 9.80665;
