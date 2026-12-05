import type { GpsSample, RawFix, SignalQuality, SmoothingMode } from '../types';
import { bearing, haversine, isValidCoord } from './geo';
import { emaStep, SMOOTHING_TAU } from './filters';

export interface ProcessorOptions {
  accuracyThresholdM: number;
  smoothing: SmoothingMode;
  /** Seconds without a fix after which the next fix is flagged as following a gap. */
  gapThresholdS?: number;
  /** Max plausible speed (m/s) used to reject position jumps. ~400 km/h. */
  maxPlausibleSpeed?: number;
  /** Max derived speed interval (s). Beyond this, derived speed is not computed. */
  maxDeriveIntervalS?: number;
}

export type ProcessResult =
  | { accepted: true; sample: GpsSample }
  | { accepted: false; reason: string; fix: RawFix };

/** Minimum speed (m/s) at which the device heading is trusted (~7 km/h). */
export const HEADING_MIN_SPEED = 2;

export function signalQuality(accuracy: number | null | undefined): SignalQuality {
  if (accuracy == null || !Number.isFinite(accuracy)) return 'none';
  if (accuracy <= 5) return 'excellent';
  if (accuracy <= 10) return 'good';
  if (accuracy <= 25) return 'fair';
  return 'poor';
}

/**
 * Converts raw Geolocation fixes into validated samples.
 * - Never modifies raw values (rawSpeed / lat / lon / accuracy are preserved).
 * - Rejects invalid, duplicate, out-of-order, inaccurate and implausible fixes.
 * - Derives speed from consecutive coordinates when the device does not report speed.
 * - Maintains a separate filtered (EMA) speed for display only.
 */
export class GpsProcessor {
  private opts: Required<ProcessorOptions>;
  private last: GpsSample | null = null;
  private consecutiveJumpRejects = 0;
  lastReliableHeading: number | null = null;

  constructor(opts: ProcessorOptions) {
    this.opts = {
      gapThresholdS: 3,
      maxPlausibleSpeed: 111, // 400 km/h
      maxDeriveIntervalS: 5,
      ...opts,
    };
  }

  setOptions(opts: Partial<ProcessorOptions>) {
    this.opts = { ...this.opts, ...opts };
  }

  /** Forget the previous sample (e.g. after pause) so no distance is bridged. */
  reset() {
    this.last = null;
    this.consecutiveJumpRejects = 0;
  }

  get previous(): GpsSample | null {
    return this.last;
  }

  process(fix: RawFix): ProcessResult {
    if (!isValidCoord(fix.lat, fix.lon)) return { accepted: false, reason: 'Invalid coordinates', fix };
    if (!Number.isFinite(fix.t) || fix.t <= 0) return { accepted: false, reason: 'Invalid timestamp', fix };
    if (!Number.isFinite(fix.accuracy) || fix.accuracy <= 0)
      return { accepted: false, reason: 'Missing accuracy', fix };
    if (fix.accuracy > this.opts.accuracyThresholdM)
      return { accepted: false, reason: `Accuracy ${fix.accuracy.toFixed(0)} m exceeds ${this.opts.accuracyThresholdM} m threshold`, fix };

    const prev = this.last;
    let dt: number | null = null;
    let dist = 0;
    if (prev) {
      if (fix.t <= prev.t) return { accepted: false, reason: 'Duplicate or out-of-order timestamp', fix };
      dt = (fix.t - prev.t) / 1000;
      dist = haversine(prev.lat, prev.lon, fix.lat, fix.lon);
      const implied = dist / dt;
      const tolerance = prev.accuracy + fix.accuracy + 10;
      if (implied > this.opts.maxPlausibleSpeed && dist > tolerance) {
        this.consecutiveJumpRejects++;
        if (this.consecutiveJumpRejects < 3) {
          return { accepted: false, reason: `Position jump (${(implied * 3.6).toFixed(0)} km/h implied)`, fix };
        }
        // Several consecutive "jumps": the previous anchor was probably wrong. Re-anchor.
        this.last = null;
        this.consecutiveJumpRejects = 0;
        return this.process(fix);
      }
    }
    this.consecutiveJumpRejects = 0;

    const devSpeedValid = fix.speed != null && Number.isFinite(fix.speed) && fix.speed >= 0;
    let speed = 0;
    let speedSource: GpsSample['speedSource'] = 'gps';
    if (devSpeedValid) {
      speed = fix.speed as number;
    } else if (prev && dt != null && dt > 0 && dt <= this.opts.maxDeriveIntervalS) {
      // Suppress jitter: displacement smaller than a fraction of the combined accuracy is noise.
      const noise = Math.min(4, ((prev.accuracy + fix.accuracy) / 2) * 0.25);
      speed = dist < noise ? 0 : dist / dt;
      speedSource = 'derived';
    } else {
      speed = 0;
      speedSource = 'derived';
    }

    const afterGap = dt != null && dt > this.opts.gapThresholdS;

    // Distance accumulation: ignore stationary jitter.
    let segmentDistance = 0;
    if (prev && dt != null) {
      const moving = speed > 0.5 || dist > Math.max(fix.accuracy, prev.accuracy);
      if (moving) segmentDistance = dist;
    }

    // Heading
    let heading: number | null = null;
    const devHeadingValid = fix.heading != null && Number.isFinite(fix.heading) && fix.heading >= 0;
    if (devHeadingValid && speed >= HEADING_MIN_SPEED) heading = fix.heading as number;
    else if (prev && speed >= HEADING_MIN_SPEED && dist > Math.max(5, fix.accuracy))
      heading = bearing(prev.lat, prev.lon, fix.lat, fix.lon);
    if (heading != null) this.lastReliableHeading = heading;

    const tau = SMOOTHING_TAU[this.opts.smoothing];
    const filteredSpeed = emaStep(prev ? prev.filteredSpeed : null, speed, afterGap ? 999 : dt ?? 0, tau);

    const sample: GpsSample = {
      t: fix.t,
      lat: fix.lat,
      lon: fix.lon,
      accuracy: fix.accuracy,
      altitude: fix.altitude,
      rawSpeed: devSpeedValid ? (fix.speed as number) : null,
      speed,
      speedSource,
      filteredSpeed,
      heading,
      dt,
      segmentDistance,
      afterGap,
    };
    this.last = sample;
    return { accepted: true, sample };
  }
}

/** Convert a browser GeolocationPosition into a RawFix without altering values. */
export function toRawFix(p: GeolocationPosition): RawFix {
  const c = p.coords;
  return {
    t: p.timestamp,
    lat: c.latitude,
    lon: c.longitude,
    accuracy: c.accuracy,
    altitude: c.altitude ?? null,
    speed: c.speed == null || Number.isNaN(c.speed) ? null : c.speed,
    heading: c.heading == null || Number.isNaN(c.heading) ? null : c.heading,
  };
}
