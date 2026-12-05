import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { useSettings } from './settings';
import type { Vehicle } from '../types';

export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useVehicles(): Vehicle[] | undefined {
  return useLiveQuery(() => db.vehicles.orderBy('createdAt').toArray(), []);
}

export function useActiveVehicle(): { vehicle: Vehicle | null | undefined; setActive: (id: string | null) => void } {
  const { settings, update } = useSettings();
  const vehicles = useVehicles();
  let vehicle: Vehicle | null | undefined = undefined;
  if (vehicles) vehicle = vehicles.find((v) => v.id === settings.activeVehicleId) ?? null;
  return { vehicle, setActive: (id) => update({ activeVehicleId: id }) };
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function useInstallPrompt() {
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(
    typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true),
  );
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setEvt(e as BeforeInstallPromptEvent); };
    const i = () => { setInstalled(true); setEvt(null); };
    window.addEventListener('beforeinstallprompt', h);
    window.addEventListener('appinstalled', i);
    return () => { window.removeEventListener('beforeinstallprompt', h); window.removeEventListener('appinstalled', i); };
  }, []);
  const prompt = async () => {
    if (!evt) return false;
    await evt.prompt();
    const r = await evt.userChoice;
    setEvt(null);
    return r.outcome === 'accepted';
  };
  const isIos = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
  return { canPrompt: evt != null, prompt, installed, isIos };
}
