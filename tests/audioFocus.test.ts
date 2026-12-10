import { describe, expect, it } from 'vitest';

describe('music-friendly audio session (iPhone)', () => {
  it('mixes when idle, ducks while Nova speaks, and leaves the mic session alone', async () => {
    const s = { type: 'auto' };
    Object.defineProperty(navigator, 'audioSession', { value: s, configurable: true });
    const a = await import('../src/services/audioFocus');
    a.initAudioFocus();
    expect(s.type).toBe('ambient');
    a.beforeSpeech();
    expect(s.type).toBe('transient');
    a.afterSpeech();
    expect(s.type).toBe('ambient');
    a.setMicOpen(true);
    expect(s.type).toBe('auto');
    a.beforeSpeech();
    expect(s.type).toBe('auto');
    a.afterSpeech();
    a.setMicOpen(false);
    expect(s.type).toBe('ambient');
  });
});
