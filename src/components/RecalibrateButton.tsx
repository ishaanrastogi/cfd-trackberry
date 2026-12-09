import { useEffect, useRef, useState } from 'react';
import { toast } from './ui';
import type { useFusion } from '../hooks/fusion';

type Phase = 'idle' | 'count' | 'moved' | 'done' | 'failed';

/**
 * Small black "Recalibrate" pill for Tests. Tap while parked: the app forgets how the phone sits in the
 * mount and relearns it from a 3-second still reading. Automatic recalibration is unchanged.
 */
export function RecalibrateButton({ fz, busy, speedMs }: { fz: ReturnType<typeof useFusion>; busy: boolean; speedMs: number | null }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [left, setLeft] = useState(3);
  const timer = useRef<number | null>(null);
  const speed = useRef(speedMs);
  speed.current = speedMs;

  const stop = () => { if (timer.current) window.clearInterval(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  useEffect(() => { if (busy) { stop(); setPhase('idle'); } }, [busy]);

  const start = async () => {
    if (!fz.enabled) { toast('Turn on motion sensors in Settings first'); return; }
    if (fz.access === 'needs-permission' && !(await fz.requestPermission())) { toast('Motion sensor access was not allowed'); return; }
    if (fz.access === 'denied' || fz.access === 'unsupported') { toast('Motion sensors are not available on this phone'); return; }
    stop();
    fz.engine.recalibrate();
    let n = 3, tries = 0;
    setLeft(n); setPhase('count');
    timer.current = window.setInterval(() => {
      const moving = (speed.current ?? 0) > 1 || !fz.engine.isStill(900);
      if (moving) {
        tries++;
        if (tries >= 4) { stop(); setPhase('failed'); window.setTimeout(() => setPhase('idle'), 3000); return; }
        fz.engine.recalibrate();
        n = 3; setLeft(n); setPhase('moved');
        return;
      }
      n--;
      if (n <= 0) { stop(); setPhase('done'); window.setTimeout(() => setPhase((p) => (p === 'done' ? 'idle' : p)), 2500); return; }
      setLeft(n); setPhase('count');
    }, 1000);
  };

  const label = phase === 'count' ? `Hold still… ${left}`
    : phase === 'moved' ? `Keep still… ${left}`
    : phase === 'done' ? 'Calibrated ✓'
    : phase === 'failed' ? 'Too much movement'
    : 'Recalibrate';

  return (
    <button
      className="btn btn-recal"
      onClick={start}
      disabled={busy || phase === 'count' || phase === 'moved'}
      aria-live="polite"
      title="Park, keep the phone still, then tap to relearn how the phone sits in its mount"
    >{label}</button>
  );
}
