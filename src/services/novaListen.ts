/**
 * Nova's ears: the browser's speech recogniser (Web Speech API).
 *  - listenOnce(): the mic button. One command, then stop.
 *  - startWake(): hands-free. Listens while the app is open for "Hey / Hello / Hi / Yo NOVA".
 * Pauses while Nova is speaking so she does not hear herself. Browsers stop recognition every so often,
 * so wake listening restarts itself. Nothing runs in the background or with the screen locked.
 */
import { novaSpeaking, onNovaSpeaking } from './nova';
import { splitWake } from '../utils/novaCommands';

/* Minimal typings: the Web Speech API is not in TypeScript's DOM lib everywhere. */
interface RecAlt { transcript: string }
interface RecResult { isFinal: boolean; 0: RecAlt; length: number }
interface RecEvent { resultIndex: number; results: { length: number; [i: number]: RecResult } }
interface Rec {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: RecEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}
type RecCtor = new () => Rec;

const ctor = (): RecCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const listenSupported = () => ctor() != null;

export type EarState = 'off' | 'wake' | 'command' | 'blocked';

export interface EarHandlers {
  /** A command was heard (wake phrase already removed). */
  onCommand: (text: string) => void;
  /** The wake phrase was heard on its own: now waiting for the command. */
  onWake: () => void;
  onState: (s: EarState) => void;
  /** Heard text, for the on-screen caption. */
  onHeard?: (text: string) => void;
}

export class NovaEars {
  private rec: Rec | null = null;
  private mode: 'off' | 'wake' | 'command' = 'off';
  private wakeWanted = false;
  private awaitingCommandUntil = 0;
  private quickEnds = 0;
  private startedAt = 0;
  private restartTimer: number | null = null;
  private speakingPaused = false;
  private unSpeak: () => void;
  private state: EarState = 'off';
  lang = 'en-US';

  constructor(private h: EarHandlers) {
    this.unSpeak = onNovaSpeaking((speaking) => {
      if (speaking) { if (this.mode === 'wake') { this.speakingPaused = true; this.kill(); this.mode = 'off'; } }
      else if (this.speakingPaused) { this.speakingPaused = false; this.scheduleWake(250); }
    });
  }

  get current(): EarState { return this.state; }
  get wakeOn() { return this.wakeWanted; }

  private setState(s: EarState) { if (s !== this.state) { this.state = s; this.h.onState(s); } }

  private kill() {
    const r = this.rec;
    this.rec = null;
    if (r) { r.onend = null; r.onresult = null; r.onerror = null; try { r.abort(); } catch { /* ignore */ } }
  }

  private make(continuous: boolean): Rec | null {
    const C = ctor();
    if (!C) return null;
    const r = new C();
    r.lang = this.lang;
    r.continuous = continuous;
    r.interimResults = continuous;
    r.maxAlternatives = 1;
    return r;
  }

  private onError = (e: { error: string }) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      this.wakeWanted = false;
      this.mode = 'off';
      this.kill();
      this.setState('blocked');
    }
  };

  /** Mic button: listen for one command now. Must be called from a tap the first time (iPhone). */
  listenOnce() {
    if (this.restartTimer) { window.clearTimeout(this.restartTimer); this.restartTimer = null; }
    this.kill();
    const r = this.make(false);
    if (!r) return;
    this.rec = r;
    this.mode = 'command';
    let heard = '';
    r.onresult = (e) => {
      const res = e.results[e.results.length - 1];
      heard = res[0].transcript;
      this.h.onHeard?.(heard);
    };
    r.onerror = this.onError;
    r.onend = () => {
      this.rec = null;
      this.mode = 'off';
      const text = heard.trim();
      if (text) this.h.onCommand(splitWake(text)?.rest ?? text);
      if (this.state !== 'blocked') { this.setState(this.wakeWanted ? 'wake' : 'off'); this.scheduleWake(400); }
    };
    try { r.start(); this.setState('command'); } catch { this.mode = 'off'; this.setState(this.wakeWanted ? 'wake' : 'off'); }
  }

  /** Hands-free wake words. Start it from a tap on iPhone. */
  startWake() {
    this.wakeWanted = true;
    this.quickEnds = 0;
    if (this.mode === 'off') this.runWake();
    if (this.state !== 'command') this.setState('wake');
  }

  stopWake() {
    this.wakeWanted = false;
    if (this.restartTimer) { window.clearTimeout(this.restartTimer); this.restartTimer = null; }
    if (this.mode === 'wake') { this.kill(); this.mode = 'off'; }
    if (this.state === 'wake') this.setState('off');
  }

  stopAll() {
    this.stopWake();
    this.kill();
    this.mode = 'off';
    this.setState('off');
  }

  destroy() { this.stopAll(); this.unSpeak(); }

  private scheduleWake(ms: number) {
    if (!this.wakeWanted || this.mode !== 'off' || this.speakingPaused) return;
    if (this.restartTimer) window.clearTimeout(this.restartTimer);
    this.restartTimer = window.setTimeout(() => { this.restartTimer = null; if (this.wakeWanted && this.mode === 'off') this.runWake(); }, ms);
  }

  private runWake() {
    if (novaSpeaking()) { this.speakingPaused = true; window.setTimeout(() => { if (this.speakingPaused && !novaSpeaking()) { this.speakingPaused = false; this.scheduleWake(200); } }, 1500); return; }
    const r = this.make(true);
    if (!r) return;
    this.rec = r;
    this.mode = 'wake';
    this.startedAt = Date.now();
    let handled = -1;
    r.onresult = (e) => {
      if (novaSpeaking()) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (i <= handled) continue;
        const res = e.results[i];
        const text = res[0].transcript;
        const w = splitWake(text);
        const waiting = Date.now() < this.awaitingCommandUntil;
        if (w) this.h.onHeard?.(text);
        if (!res.isFinal) continue;
        handled = i;
        if (w) {
          if (w.rest.split(' ').filter(Boolean).length >= 1 && /[a-z0-9]/i.test(w.rest)) { this.awaitingCommandUntil = 0; this.h.onCommand(w.rest); }
          else { this.awaitingCommandUntil = Date.now() + 7000; this.h.onWake(); }
        } else if (waiting && text.trim()) {
          this.awaitingCommandUntil = 0;
          this.h.onHeard?.(text);
          this.h.onCommand(text.trim());
        }
      }
    };
    r.onerror = this.onError;
    r.onend = () => {
      this.rec = null;
      this.mode = 'off';
      // Back off if the browser keeps ending straight away (e.g. no mic, or another app has it).
      this.quickEnds = Date.now() - this.startedAt < 1500 ? this.quickEnds + 1 : 0;
      this.scheduleWake(this.quickEnds > 4 ? 4000 : 300);
    };
    try { r.start(); } catch { this.mode = 'off'; this.scheduleWake(1500); }
  }

  /** True while waiting for the command after a bare "Hey NOVA". */
  get awaiting() { return Date.now() < this.awaitingCommandUntil; }
}
