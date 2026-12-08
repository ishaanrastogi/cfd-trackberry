import { useEffect, useState } from 'react';
import { useGps } from './gps';
import { useSettings } from './settings';
import { fusion } from '../services/fusionService';

/** Turns sensor fusion on while the calling page is open (if enabled in Settings). */
export function useFusion() {
  const { settings } = useSettings();
  const { subscribe } = useGps();
  const on = settings.sensorFusion;
  const [, bump] = useState(0);

  useEffect(() => {
    if (!on) return;
    const release = fusion.acquire();
    const unsub = fusion.subscribe(() => bump((n) => n + 1));
    const unGps = subscribe((s) => fusion.engine.gps({ t: s.t, speed: s.speed, accuracy: s.accuracy }));
    // Re-render now and then so the status badge follows learning progress.
    const id = window.setInterval(() => bump((n) => n + 1), 1000);
    return () => { release(); unsub(); unGps(); window.clearInterval(id); };
  }, [on, subscribe]);

  return {
    enabled: on,
    state: on ? fusion.state : 'off' as const,
    access: fusion.access,
    engine: fusion.engine,
    requestPermission: () => fusion.requestPermission(),
  };
}
