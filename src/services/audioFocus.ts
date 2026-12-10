/**
 * Let the driver's music carry on around Nova.
 *
 * A web app cannot tell Spotify / Apple Music to play again. What it can do is ask the phone to treat its own
 * sounds as short interruptions, so the phone lowers the music and restores it by itself:
 *  - iPhone (Safari 16.4+): the Audio Session API. "ambient" = mix with music (beeps), "transient" = a short
 *    prompt that ducks music and gives it back afterwards (Nova speaking).
 *  - Everywhere: release the app's own audio between sounds (Web Audio is suspended when idle).
 * While talk-back listening is on, the microphone is open; the phone then decides on its own (often pausing
 * music on iPhone), so we leave the session alone.
 */
import { MUSIC_FRIENDLY_AUDIO } from './config';

type SessionType = 'auto' | 'playback' | 'transient' | 'transient-solo' | 'ambient' | 'play-and-record';
interface AudioSessionLike { type: SessionType }

const session = (): AudioSessionLike | null => {
  if (typeof navigator === 'undefined') return null;
  const s = (navigator as unknown as { audioSession?: AudioSessionLike }).audioSession;
  return s && typeof s.type === 'string' ? s : null;
};

let micOpen = false;
let speaking = false;

function set(t: SessionType) {
  const s = session();
  if (!s || !MUSIC_FRIENDLY_AUDIO) return;
  try { if (s.type !== t) s.type = t; } catch { /* not allowed right now */ }
}

function idleType(): SessionType { return micOpen ? 'auto' : 'ambient'; }

/** Call once at start-up. */
export function initAudioFocus() { set(idleType()); }

/** Nova is about to speak. */
export function beforeSpeech() { speaking = true; if (!micOpen) set('transient'); }

/** Nova finished speaking: hand the audio back so music can resume. */
export function afterSpeech() { speaking = false; set(idleType()); }

/** Talk-back listening opened / closed the microphone. */
export function setMicOpen(open: boolean) {
  if (micOpen === open) return;
  micOpen = open;
  if (!speaking) set(open ? 'auto' : 'ambient');
}

export const musicFriendly = () => MUSIC_FRIENDLY_AUDIO;
