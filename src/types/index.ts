// Core domain types for CFD TRACKBERRY.

import type { CrewCar } from '../utils/crew';

export type SpeedUnit = 'kmh' | 'mph';
export type DistanceUnit = 'km' | 'mi';
export type SmoothingMode = 'responsive' | 'balanced' | 'extra';
export type MapStyleId = 'auto' | 'dark' | 'standard' | 'satellite';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type TrafficApiVersion = 'v1' | 'orbis';
export type TrafficProvider = 'here' | 'tomtom';

/** Where a speed value came from. */
export type SpeedSource = 'gps' | 'derived';

/** Raw position fix as received from the Geolocation API (never modified). */
export interface RawFix {
  t: number; // epoch ms (from GeolocationPosition.timestamp)
  lat: number;
  lon: number;
  accuracy: number; // metres (horizontal, 95% per spec but varies by device)
  altitude: number | null;
  speed: number | null; // m/s as reported by device, null if unavailable
  heading: number | null; // degrees true north, null/NaN if unavailable
}

/** A processed GPS sample with derived values. Raw fields are preserved. */
export interface GpsSample {
  t: number;
  lat: number;
  lon: number;
  accuracy: number;
  altitude: number | null;
  /** Device-reported speed in m/s (null if not provided). */
  rawSpeed: number | null;
  /** Speed used for calculations in m/s: device speed, or derived from positions. */
  speed: number;
  speedSource: SpeedSource;
  /** Smoothed speed in m/s for display (never used to compute performance results). */
  filteredSpeed: number;
  /** Heading in degrees, null when unreliable. */
  heading: number | null;
  /** Seconds since the previous accepted sample (null for first). */
  dt: number | null;
  /** Distance in metres from previous accepted sample counted toward trip distance. */
  segmentDistance: number;
  /** True if this sample follows a signal gap (segment break). */
  afterGap: boolean;
}

export type GpsStatus =
  | 'idle'
  | 'requesting'
  | 'denied'
  | 'unavailable'
  | 'unsupported'
  | 'acquiring'
  | 'active'
  | 'lost';

export type SignalQuality = 'none' | 'poor' | 'fair' | 'good' | 'excellent';

export interface GpsRejection {
  t: number;
  reason: string;
}

// ---------------- Vehicles ----------------

export type VehicleCondition = 'stock' | 'modified' | 'oem_plus';
export type SpecSource = 'manufacturer' | 'estimate' | 'measured';

export interface SpecValue {
  value: number | null;
  source: SpecSource;
}

export interface TyreSpec {
  wheelBrand?: string;
  wheelModel?: string;
  wheelSize?: string;
  tyreBrand?: string;
  tyreModel?: string;
  width?: number | null;
  aspect?: number | null;
  rim?: number | null;
  compound?: string;
  pressure?: string;
}

export interface Vehicle {
  id: string;
  nickname: string;
  make: string;
  model: string;
  variant: string;
  year: number | null;
  registrationYear: number | null;
  fuelType: string;
  transmission: string;
  drivetrain: string;
  engineType: string;
  engineCode: string;
  displacementCc: number | null;
  cylinders: number | null;
  aspiration: '' | 'na' | 'turbo' | 'supercharged' | 'twincharged' | 'electric';
  bodyType: string;
  colour: string;
  photo: string | null; // data URL (resized)
  condition: VehicleCondition;
  modProfile: string; // e.g. "Code6 Stage 2"
  specs: {
    factoryHp: SpecValue;
    currentHp: SpecValue;
    factoryTorqueNm: SpecValue;
    currentTorqueNm: SpecValue;
    factoryWeightKg: SpecValue;
    currentWeightKg: SpecValue;
    octane: SpecValue;
    factory0to100: SpecValue;
    estimated0to100: SpecValue;
  };
  tyres: TyreSpec;
  notes: string;
  isExample?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ModCategory =
  | 'engine'
  | 'transmission'
  | 'suspension'
  | 'wheels'
  | 'braking'
  | 'weight_aero';

export interface Modification {
  id: string;
  vehicleId: string;
  category: ModCategory;
  type: string; // e.g. "ECU remap" or "Custom"
  name: string;
  brand: string;
  model: string;
  installDate: string; // yyyy-mm-dd
  cost: number | null;
  description: string;
  notes: string;
  createdAt: number;
}

// ---------------- Trips ----------------

export interface Trip {
  id: string;
  vehicleId: string | null;
  name: string;
  startedAt: number;
  endedAt: number;
  /** Moving + stationary time while recording (pauses excluded), seconds. */
  durationS: number;
  distanceM: number;
  maxSpeed: number; // m/s (raw-based)
  avgSpeed: number; // m/s = distance / duration
  sampleCount: number;
  gapCount: number;
  bbox: [number, number, number, number] | null; // minLon,minLat,maxLon,maxLat
  notes: string;
  /** Part of distanceM estimated across times the app was in the background (m). Missing on older trips. */
  estimatedM?: number;
  /** How many background gaps were filled with an estimate. */
  estimatedGaps?: number;
}

export interface TripSample extends GpsSample {
  seq?: number;
  tripId: string;
  /** Cumulative distance at this sample (m). */
  cumDistance: number;
  /** Which recording segment (increments after pause/resume or signal loss). */
  segment: number;
  /**
   * Set on the first sample after the app was in the background: its segmentDistance is an estimate of the distance
   * driven while away ('route' = road routing, 'detour' = straight line × trip bendiness, 'straight' = barely moved).
   */
  gapFill?: 'route' | 'detour' | 'straight';
}

// ---------------- Performance ----------------

export type TestKind = 'speed' | 'distance';

export interface TestDefinition {
  id: string;
  name: string;
  kind: TestKind;
  /** For speed tests: start and end speed in km/h. */
  fromKmh?: number;
  toKmh?: number;
  /** For distance tests: distance in metres (from standstill). */
  distanceM?: number;
  builtIn: boolean;
}

export type RunMode = 'auto' | 'manual';

export type QualityGrade = 'good' | 'fair' | 'poor' | 'invalid';

export interface RunQuality {
  grade: QualityGrade;
  score: number; // 0..100
  issues: string[];
  avgAccuracy: number;
  worstAccuracy: number;
  avgIntervalS: number;
  maxGapS: number;
  sampleCount: number;
  derivedSpeedSamples: number;
}

export type NovaPersona = 'flirty' | 'charming' | 'engineer';

export interface RunResult {
  completed: boolean;
  elapsedS: number | null;
  startSpeedKmh: number | null;
  endSpeedKmh: number | null;
  distanceM: number | null;
  trapSpeedKmh: number | null;
  peakSpeedKmh: number | null;
  avgAccelMs2: number | null;
  peakAccelMs2: number | null;
  startEstimated: boolean;
  endEstimated: boolean;
  startT: number | null;
  endT: number | null;
  /** Split times keyed by label, e.g. "0-60": 4.1 */
  splits: { label: string; elapsedS: number; estimated: boolean }[];
  quality: RunQuality;
  failureReason?: string;
  /** Set when motion sensors refined the GPS timing (launch onset / finish between fixes). */
  fusion?: { startShiftS: number | null; endShiftS: number | null; gpsElapsedS: number | null; mode?: 'fused' | 'interpolated' };
  /** Estimated ± error of elapsedS in seconds (advanced timing). */
  uncertaintyS?: number;
}

export interface PerformanceRun {
  id: string;
  vehicleId: string | null;
  testId: string;
  testName: string;
  definition: TestDefinition;
  mode: RunMode;
  startedAt: number;
  result: RunResult;
  notes: string;
  /** The car it was driven in, as it was then. Missing when no car was saved, and on older runs. */
  car?: CrewCar;
  /** Motion-sensor data around the run (horizontal acceleration in the phone frame, m/s²). */
  imu?: RunImu;
}

export interface RunImu {
  /** Epoch ms of the first sample; t holds ms offsets from it. */
  t0: number;
  t: number[];
  hx: number[];
  hy: number[];
  hz: number[];
  /** Learned forward axis in the phone frame, if known. */
  forward: [number, number, number] | null;
  /** "Up" (opposite of gravity) in the phone frame, if known; with forward it gives the lateral axis. */
  up?: [number, number, number] | null;
}

export interface RunSample {
  seq?: number;
  runId: string;
  t: number;
  lat: number;
  lon: number;
  accuracy: number;
  rawSpeed: number | null;
  speed: number;
  speedSource: SpeedSource;
  heading: number | null;
  /** Metres above sea level (missing on runs saved before height was recorded). */
  altitude?: number | null;
}

// ---------------- Settings ----------------

export interface AppSettings {
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
  smoothing: SmoothingMode;
  accuracyThresholdM: number;
  mapStyle: MapStyleId;
  /** Live map: keep north up, or turn the map with the driving direction. */
  mapOrientation: 'north' | 'heading';
  trafficEnabled: boolean;
  trafficIncidents: boolean;
  trafficRefreshS: number;
  trafficApiVersion: TrafficApiVersion;
  trafficProvider: TrafficProvider;
  hereKey: string; // user-entered HERE key (stored locally only)
  tomtomKey: string; // user-entered key (stored locally only)
  maptilerKey: string;
  trafficProxyUrl: string;
  soundAlerts: boolean;
  vibrationAlerts: boolean;
  theme: ThemeMode;
  showDiagnostics: boolean;
  keepScreenAwake: boolean;
  launchThresholdKmh: number;
  maxInterpolationGapS: number;
  safetyAcknowledged: boolean;
  activeVehicleId: string | null;
  liveLayout: 'map' | 'telemetry';
  // Nova voice co-pilot
  novaEnabled: boolean;
  novaAddress: string;
  novaVoiceURI: string;
  novaRate: number;
  novaPitch: number;
  gMeterSource: 'gps' | 'sensor';
  /** GPS + motion sensor fusion for Track mode and launch timing. */
  sensorFusion: boolean;
  /** One-time migration marker for Nova's race-engineer voice defaults. */
  /** Nova's character: flirty (US), charming (British, flirty but professional) or race engineer (US). */
  novaPersona?: NovaPersona;
  /** Mic button and voice commands. */
  novaVoiceCommands: boolean;
  /** Hands-free "Hey NOVA" listening while the app is open. */
  novaWakeWord: boolean;
  /** Also wake on just "Hey / Hi / Hello / Good morning" (no "Nova") at the start of a sentence. */
  novaShortWake?: boolean;
  /** Speech recognition language ('' = automatic). */
  novaListenLang: string;
  /** Groq API key for Nova chat (stored on this phone only). '' = chat off. */
  groqKey?: string;
  /** Groq model for Nova chat. */
  groqModel?: string;
  /** Let Nova chat (through Groq) when what you say isn't a command. */
  novaChat?: boolean;
  /** Let Nova remember facts about you between chats. */
  novaRemember?: boolean;
  showGMeter: boolean;
  novaVolume: number;
  novaSpeedAlerts: boolean;
  novaThresholdsKmh: number[];
  novaGpsAlerts: boolean;
  novaTripAnnouncements: boolean;
  novaPerfCallouts: boolean;
  trackLayout: TrackLayout | null;
}

export interface TrackGate { lat: number; lon: number; heading: number; widthM: number; anyDirection?: boolean }
/** Start (and optional separate finish) line, remembered for the next visit. */
export interface TrackLayout { start: TrackGate; finish: TrackGate | null; savedAt: number }

/** A Track-tab session: the start/finish gate, every lap and the GPS line (for lap maps). */
export interface TrackPoint { t: number; lat: number; lon: number; speed: number; accuracy: number; altitude?: number | null }
export interface TrackSession {
  id: string;
  name: string;
  startedAt: number;
  endedAt: number;
  gate: TrackGate;
  /** Separate finish line (sprint / point-to-point). */
  finish?: TrackGate | null;
  laps: { n: number; timeS: number; startT: number; endT: number; estimated: boolean }[];
  points: TrackPoint[];
  bestLapS: number | null;
  /** Name given to this track; every session on the same track shares it. */
  trackName?: string;
  /** The car it was driven in, as it was then. Missing when no car was saved, and on older sessions. */
  car?: CrewCar;
  /** Motion-sensor data for the session (recorded when sensor fusion is on), ~20 Hz. */
  imu?: RunImu;
}
