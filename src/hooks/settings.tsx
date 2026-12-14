import { BETTER_DARK_MODE } from '../services/config';
import { safeLocal } from '../utils/safeStorage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppSettings, ResolvedTheme } from '../types';
import type { TrafficConfig } from '../services/traffic';
import { db } from '../database/db';
import { ENV } from '../services/config';

const STORAGE_KEY = 'hct.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  speedUnit: 'kmh',
  distanceUnit: 'km',
  smoothing: 'balanced',
  accuracyThresholdM: 50,
  mapStyle: 'auto',
  mapOrientation: 'heading',
  trafficEnabled: true,
  trafficIncidents: true,
  trafficRefreshS: 120,
  trafficApiVersion: 'v1',
  trafficProvider: 'tomtom',
  hereKey: '',
  tomtomKey: '',
  maptilerKey: '',
  trafficProxyUrl: '',
  soundAlerts: true,
  vibrationAlerts: true,
  theme: 'system',
  showDiagnostics: false,
  keepScreenAwake: true,
  launchThresholdKmh: 1,
  maxInterpolationGapS: 1,
  safetyAcknowledged: false,
  activeVehicleId: null,
  liveLayout: 'map',
  novaEnabled: true,
  novaAddress: '',
  novaPersona: 'engineer',
  novaVoiceCommands: true,
  novaWakeWord: false,
  novaShortWake: true,
  novaListenLang: '',
  groqKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  novaChat: true,
  novaRemember: true,
  novaVoiceURI: '',
  novaRate: 1.05,
  novaPitch: 1.0,
  gMeterSource: 'gps',
  sensorFusion: true,
  showGMeter: true,
  novaVolume: 1,
  novaSpeedAlerts: true,
  novaThresholdsKmh: [50, 60, 80, 120, 140, 160, 180, 200, 220, 250, 300],
  novaGpsAlerts: true,
  novaTripAnnouncements: true,
  novaPerfCallouts: true,
  trackLayout: null,
};

/** Migrate values from older versions (e.g. the retired 'midnight' theme and garage). */
function normalise(s: AppSettings): AppSettings {
  const theme = (['system', 'light', 'dark'] as string[]).includes(s.theme) ? s.theme : 'dark';
  // v2: the old 25 m default rejected most iPhone fixes indoors / in cities; 50 m is the new default.
  const accuracyThresholdM = s.accuracyThresholdM === 25 ? 50 : s.accuracyThresholdM;
  // v3: Nova became a calm race engineer: drop the old "sir" address and the bright pitch, once.
  const nova = s.novaPersona && ['engineer', 'flirty', 'charming'].includes(s.novaPersona) ? {} : {
    novaPersona: 'engineer' as const,
    novaAddress: s.novaAddress === 'sir' ? '' : s.novaAddress,
    novaPitch: s.novaPitch === 1.2 ? 1.0 : s.novaPitch,
    novaRate: s.novaRate === 1.1 ? 1.05 : s.novaRate,
  };
  // TomTom is the default traffic provider. Keep HERE only for someone who entered a HERE key.
  const trafficProvider = s.trafficProvider === 'here' && s.hereKey?.trim() ? 'here' : 'tomtom';
  return { ...s, ...nova, theme, accuracyThresholdM, trafficProvider, activeVehicleId: null };
}

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

export function loadSettings(): AppSettings {
  try {
    const raw = safeLocal.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalise({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

interface Ctx {
  settings: AppSettings;
  update: (patch: Partial<AppSettings>) => void;
  reset: () => void;
  /** Effective keys: user-entered key overrides the build-time env key. */
  tomtomKey: string;
  hereKey: string;
  maptilerKey: string;
  trafficProxyUrl: string;
  /** The traffic provider and key in use. */
  trafficCfg: TrafficConfig;
  /** The theme actually shown ('system' resolved against the OS setting). */
  resolvedTheme: ResolvedTheme;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [systemLight, setSystemLight] = useState(() => !!media?.matches);
  useEffect(() => {
    if (!media) return;
    const h = (e: MediaQueryListEvent) => setSystemLight(e.matches);
    media.addEventListener('change', h);
    return () => media.removeEventListener('change', h);
  }, []);
  const resolvedTheme: ResolvedTheme = settings.theme === 'system' ? (systemLight ? 'light' : 'dark') : settings.theme;
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.classList.toggle('dm2', BETTER_DARK_MODE);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolvedTheme === 'light' ? '#f1f1f2' : '#0a0a0b');
  }, [resolvedTheme]);

  useEffect(() => {
    safeLocal.setItem(STORAGE_KEY, JSON.stringify(settings));
    // Mirror into IndexedDB so settings are included in JSON backups.
    void db.settings.put({ key: 'app', value: settings }).catch(() => undefined);
  }, [settings]);

  // If localStorage was cleared but IndexedDB still has settings (e.g. after restore), recover.
  useEffect(() => {
    if (safeLocal.getItem(STORAGE_KEY)) return;
    void db.settings.get('app').then((row) => {
      if (row?.value) setSettings(normalise({ ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) }));
    }).catch(() => undefined);
  }, []);

  const update = useCallback((patch: Partial<AppSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const reset = useCallback(() => setSettings((s) => ({ ...DEFAULT_SETTINGS, activeVehicleId: s.activeVehicleId, safetyAcknowledged: s.safetyAcknowledged })), []);

  const value = useMemo<Ctx>(() => {
    const tomtomKey = settings.tomtomKey.trim() || ENV.tomtomKey;
    const hereKey = settings.hereKey.trim() || ENV.hereKey;
    const trafficProxyUrl = settings.trafficProxyUrl.trim() || ENV.trafficProxyUrl;
    const trafficCfg: TrafficConfig = settings.trafficProvider === 'tomtom'
      ? { provider: 'tomtom', key: tomtomKey, proxyUrl: trafficProxyUrl, version: settings.trafficApiVersion }
      : { provider: 'here', key: hereKey, proxyUrl: '', version: settings.trafficApiVersion };
    return {
      settings,
      update,
      reset,
      tomtomKey,
      hereKey,
      maptilerKey: settings.maptilerKey.trim() || ENV.maptilerKey,
      trafficProxyUrl,
      trafficCfg,
      resolvedTheme,
    };
  }, [settings, update, reset, resolvedTheme]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('useSettings outside provider');
  return c;
}

/** Reload settings from IndexedDB (after a backup restore). */
export async function reloadSettingsFromDb(): Promise<void> {
  const row = await db.settings.get('app');
  if (row?.value) safeLocal.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) }));
}
