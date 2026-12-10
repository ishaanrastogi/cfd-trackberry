/** Hands voice commands to the Tests page (which may not be open yet). */
export type BusCmd = { type: 'arm'; testId: string } | { type: 'cancel' };
type Handler = (c: BusCmd) => boolean;

let handler: Handler | null = null;
let pending: BusCmd | null = null;

export const novaBus = {
  /** Returns false if nobody could act on it (e.g. cancel with no Tests page open). */
  send(c: BusCmd): boolean {
    if (handler && handler(c)) return true;
    if (c.type === 'arm') { pending = c; return true; }
    return false;
  },
  register(h: Handler): () => void {
    handler = h;
    const p = pending;
    pending = null;
    if (p) h(p);
    return () => { if (handler === h) handler = null; };
  },
};
