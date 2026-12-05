import { describe, expect, it } from 'vitest';
import { SpeedAlertTracker, speedLine, spokenDistance, spokenDuration, DEFAULT_SPEED_THRESHOLDS_KMH } from '../src/services/nova';

describe('Nova speed alerts', () => {
  it('announces each threshold once on the way up', () => {
    const tr = new SpeedAlertTracker(DEFAULT_SPEED_THRESHOLDS_KMH, 5, 0);
    const said: number[] = [];
    for (let v = 0; v <= 130; v += 1) { const t = tr.update(v, v * 1000); if (t != null) said.push(t); }
    expect(said).toEqual([50, 60, 80, 120]);
  });
  it('does not repeat when hovering around a threshold (hysteresis)', () => {
    const tr = new SpeedAlertTracker([50], 5, 0);
    const seq = [48, 50, 49, 51, 47, 50.5, 49];
    const said = seq.map((v, i) => tr.update(v, i * 1000)).filter((x) => x != null);
    expect(said).toEqual([50]);
  });
  it('re-arms after slowing well below', () => {
    const tr = new SpeedAlertTracker([50], 5, 0);
    expect(tr.update(55, 0)).toBe(50);
    expect(tr.update(40, 1000)).toBeNull();
    expect(tr.update(52, 2000)).toBe(50);
  });
  it('a big jump announces only the highest crossed threshold', () => {
    const tr = new SpeedAlertTracker(DEFAULT_SPEED_THRESHOLDS_KMH, 5, 0);
    expect(tr.update(85, 0)).toBe(80);
  });
  it('higher speeds are spoken as warnings', () => {
    expect(speedLine(140, 'kilometres per hour', 140).toLowerCase()).toMatch(/warning|watch|legal/);
    expect(speedLine(250, 'kilometres per hour', 250).toLowerCase()).toMatch(/track/);
  });
  it('formats spoken summaries', () => {
    expect(spokenDistance(12400, 'km')).toBe('12.4 kilometres');
    expect(spokenDistance(450, 'km')).toBe('450 metres');
    expect(spokenDuration(3900)).toBe('1 hour 5 minutes');
    expect(spokenDuration(42)).toBe('42 seconds');
  });
});
