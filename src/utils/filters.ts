import type { SmoothingMode } from '../types';

/**
 * Time constants (seconds) for the time-aware exponential moving average used for the
 * displayed speed. Smaller = more responsive, larger = smoother but more lag.
 */
export const SMOOTHING_TAU: Record<SmoothingMode, number> = {
  responsive: 0.25,
  balanced: 0.7,
  extra: 1.5,
};

export const SMOOTHING_LABEL: Record<SmoothingMode, string> = {
  responsive: 'Responsive',
  balanced: 'Balanced',
  extra: 'Extra Smooth',
};

/**
 * Time-aware EMA: alpha = 1 - exp(-dt / tau). Handles irregular sampling intervals correctly,
 * unlike a fixed-alpha EMA. Returns the new filtered value.
 */
export function emaStep(prev: number | null, value: number, dtS: number, tau: number): number {
  if (prev == null || !Number.isFinite(prev) || dtS <= 0 || tau <= 0) return value;
  // After a long gap, reset to the new reading rather than blending stale data.
  if (dtS > 5) return value;
  const alpha = 1 - Math.exp(-dtS / tau);
  return prev + alpha * (value - prev);
}
