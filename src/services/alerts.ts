// Sound and vibration feedback (used for performance test events). Respects user settings.
let ctx: AudioContext | null = null;

export function beep(freq = 880, durationMs = 120, volume = 0.15): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = volume;
    osc.connect(gain).connect(ctx.destination);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.02);
  } catch {
    /* audio not available */
  }
}

export function vibrate(pattern: number | number[]): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}

export function alertEvent(kind: 'armed' | 'start' | 'finish' | 'abort', opts: { sound: boolean; vibration: boolean }): void {
  const tones = { armed: [660, 90], start: [990, 120], finish: [1320, 300], abort: [220, 300] } as const;
  const pattern = { armed: 40, start: 80, finish: [100, 60, 100], abort: [300] } as const;
  if (opts.sound) beep(tones[kind][0], tones[kind][1]);
  if (opts.vibration) vibrate(pattern[kind] as number | number[]);
}
