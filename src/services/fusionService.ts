/**
 * App-wide sensor fusion service: one motion listener feeding one MotionFusion engine.
 * Pages that need it (Track, Tests) start it; it stops when nothing uses it.
 */
import { MotionFusion, type FusionState, type V3 } from '../utils/fusion';

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };
export type MotionAccess = 'unsupported' | 'needs-permission' | 'denied' | 'granted' | 'unknown';

class FusionService {
  engine = new MotionFusion();
  access: MotionAccess = typeof window !== 'undefined' && 'DeviceMotionEvent' in window ? 'unknown' : 'unsupported';
  private users = 0;
  private listening = false;
  private gotEvent = false;
  private listeners = new Set<() => void>();
  private probe: number | null = null;

  private onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity, l = e.acceleration;
    const aig: V3 | null = a && a.x != null && a.y != null && a.z != null ? [a.x, a.y, a.z] : null;
    const lin: V3 | null = l && l.x != null && l.y != null && l.z != null ? [l.x, l.y, l.z] : null;
    if (!aig) return;
    if (!this.gotEvent) { this.gotEvent = true; this.setAccess('granted'); }
    // Event timestamps are relative to the page's time origin; convert to epoch ms like GPS times.
    // Older Android WebViews give an epoch timestamp instead.
    const ts = e.timeStamp;
    const t = typeof ts !== 'number' || !(ts > 0) ? Date.now() : ts > 1e12 ? ts : performance.timeOrigin ? performance.timeOrigin + ts : Date.now();
    this.engine.motion(t, aig, lin);
  };

  private setAccess(a: MotionAccess) { if (this.access !== a) { this.access = a; this.emit(); } }
  private emit() { this.listeners.forEach((l) => l()); }
  subscribe(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }

  get state(): FusionState { return this.listening ? this.engine.state : 'off'; }

  acquire() {
    this.users++;
    if (this.users === 1) this.listen();
    return () => { this.users = Math.max(0, this.users - 1); if (!this.users) this.unlisten(); };
  }

  private listen() {
    if (this.access === 'unsupported' || this.listening) return;
    window.addEventListener('devicemotion', this.onMotion);
    this.listening = true;
    // iPhone (Safari and Chrome) delivers nothing until permission is granted from a tap.
    const ctor = (window as unknown as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent;
    if (this.probe) window.clearTimeout(this.probe);
    this.probe = window.setTimeout(() => {
      if (!this.gotEvent) this.setAccess(ctor?.requestPermission ? 'needs-permission' : 'unsupported');
    }, 1500);
    this.emit();
  }

  private unlisten() {
    window.removeEventListener('devicemotion', this.onMotion);
    this.listening = false;
    this.emit();
  }

  /** Must be called from a tap on iPhone. */
  async requestPermission(): Promise<boolean> {
    const ctor = (window as unknown as { DeviceMotionEvent?: MotionCtor }).DeviceMotionEvent;
    if (!ctor) { this.setAccess('unsupported'); return false; }
    if (ctor.requestPermission) {
      try {
        const r = await ctor.requestPermission();
        if (r !== 'granted') { this.setAccess('denied'); return false; }
      } catch { this.setAccess('denied'); return false; }
    }
    this.setAccess('granted');
    if (this.users && !this.listening) this.listen();
    return true;
  }
}

export const fusion = new FusionService();
