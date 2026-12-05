import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppSettings } from '../types';
import { db } from '../database/db';
import { ENV } from '../services/config';

const STORAGE_KEY = 'hct.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  speedUnit: 'kmh',
  distanceUnit: 'km',
  smoothing: 'balanced',
  accuracyThresholdM: 25,
  mapStyle: 'dark',
  trafficEnabled: true,
  trafficIncidents: true,
  trafficRefreshS: 120,
  trafficApiVersion: 'v1',
  tomtomKey: '',
  maptilerKey: '',
  trafficProxyUrl: '',
  soundAlerts: true,
  vibrationAlerts: true,
  theme: 'dark',
  showDiagnostics: false,
  keepScreenAwake: true,
  launchThresholdKmh: 1,
  maxInterpolationGapS: 1,
  safetyAcknowledged: false,
  activeVehicleId: null,
  liveLayout: 'map',
  novaEnabled: true,
  novaAddress: 'sir',
  novaVoiceURI: '',
  novaRate: 1.1,
  novaPitch: 1.2,
  gMeterSource: 'gps',
  showGMeter: true,
  novaVolume: 1,
  novaSpeedAlerts: true,
  novaThresholdsKmh: [50, 60, 80, 120, 140, 160, 180, 200, 220, 250, 300],
  novaGpsAlerts: true,
  novaTripAnnouncements: true,
  novaPerfCallouts: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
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
  maptilerKey: string;
  trafficProxyUrl: string;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    // Mirror into IndexedDB so settings are included in JSON backups.
    void db.settings.put({ key: 'app', value: settings }).catch(() => undefined);
    document.documentElement.dataset.theme = settings.theme;
  }, [settings]);

  // If localStorage was cleared but IndexedDB still has settings (e.g. after restore), recover.
  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY)) return;
    void db.settings.get('app').then((row) => {
      if (row?.value) setSettings({ ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) });
    });
  }, []);

  const update = useCallback((patch: Partial<AppSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const reset = useCallback(() => setSettings((s) => ({ ...DEFAULT_SETTINGS, activeVehicleId: s.activeVehicleId, safetyAcknowledged: s.safetyAcknowledged })), []);

  const value = useMemo<Ctx>(() => ({
    settings,
    update,
    reset,
    tomtomKey: settings.tomtomKey.trim() || ENV.tomtomKey,
    maptilerKey: settings.maptilerKey.trim() || ENV.maptilerKey,
    trafficProxyUrl: settings.trafficProxyUrl.trim() || ENV.trafficProxyUrl,
  }), [settings, update, reset]);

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
  if (row?.value) localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) }));
}
