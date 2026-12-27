import { beforeEach, describe, expect, it } from 'vitest';
import { heightAt, lapLength, lapPath, lapReport, niceRange, runReport, withDeltas } from '../src/utils/driveReport';
import { findTrack, groupTracks, summarizeSession } from '../src/utils/trackRecords';
import { gpsGSeries } from '../src/utils/trackTelemetry';
import { BUILT_IN_TESTS, analyzeRun } from '../src/utils/performance';
import { retimeRun } from '../src/utils/fusedRun';
import { fmtSlope } from '../src/utils/format';
import { destination } from '../src/utils/geo';
import { db } from '../src/database/db';
import { bestRuns, getTrackSummaries, renameTrack } from '../src/database/repo';
import type { PerformanceRun, RunSample, TrackPoint, TrackSession } from '../src/types';

const T0 = 1_700_000_000_000;

/** Constant acceleration up a constant slope, 1 Hz like a phone. */
function makeRun(testId: string, accel: number, startKmh: number, slope = 0.02, id = 'r', altitude = true): { run: PerformanceRun; samples: RunSample[] } {
  const def = BUILT_IN_TESTS.find((t) => t.id === testId)!;
  const samples: RunSample[] = [];
  for (let i = -3; i <= 40; i++) {
    const tm = startKmh > 0 ? i : Math.max(0, i);
    const v = Math.max(0, startKmh / 3.6 + accel * tm), d = (startKmh / 3.6) * tm + 0.5 * accel * tm * tm;
    const [lat, lon] = destination(51.5, -0.12, 0, d);
    samples.push({ runId: id, t: T0 + i * 1000, lat, lon, accuracy: 3, rawSpeed: v, speed: v, speedSource: 'gps', heading: 0, ...(altitude ? { altitude: 100 + d * slope } : {}) });
  }
  const result = retimeRun(analyzeRun(samples, def), samples, def, 1, [], null).result;
  return { run: { id, vehicleId: null, testId, testName: def.name, definition: def, mode: 'auto', startedAt: T0, result, notes: '' }, samples };
}

describe('run report', () => {
  it('gives 10 km/h splits, distance and slope for a rolling test', () => {
    const { run, samples } = makeRun('100-200', 2.5, 90);
    const rep = runReport(run, samples)!;
    const items = rep.splits[0].items;
    expect(items.map((s) => s.label)).toEqual(['100–110', '100–120', '100–130', '100–140', '100–150', '100–160', '100–170', '100–180', '100–190', '100–200']);
    items.forEach((s, i) => expect(s.timeS).toBeCloseTo(((i + 1) * 10) / 3.6 / 2.5, 1));
    expect(items[9].timeS).toBe(run.result.elapsedS);
    expect(rep.slopePct!).toBeCloseTo(2, 0);
    expect(rep.trace[0].height).toBe(0);
    expect(rep.trace[80].accel!).toBeCloseTo(2.5 / 9.80665, 2);
    expect(rep.distanceM).toBe(run.result.distanceM);
  });
  it('agrees with the splits saved on a standing run', () => {
    const { run, samples } = makeRun('0-100', 3, 0);
    const items = runReport(run, samples)!.splits[0].items;
    for (const s of run.result.splits) expect(items.find((x) => x.label === s.label)!.timeS).toBe(s.elapsedS);
    for (let i = 1; i < items.length; i++) expect(items[i].timeS).toBeGreaterThan(items[i - 1].timeS);
  });
  it('shows distance splits and speeds reached for the quarter mile', () => {
    const { run, samples } = makeRun('quarter', 3, 0);
    const rep = runReport(run, samples)!;
    expect(rep.splits[0].items.map((s) => s.label)).toEqual(['60 ft', '330 ft', '1/8 mile', '1000 ft', '1/4 mile']);
    expect(rep.splits[1].items[0].label).toBe('0–20');
  });
  it('works without height, as on runs saved earlier', () => {
    const { run, samples } = makeRun('0-60', 3, 0, 0, 'old', false);
    const rep = runReport(run, samples)!;
    expect(rep.hasHeight).toBe(false);
    expect(rep.slopePct).toBeNull();
    expect(heightAt(samples)).toBeNull();
  });
  it('does not call a road flat when the phone kept repeating one height', () => {
    const { run, samples } = makeRun('60-100', 2.15, 55, 0.03);
    const stuck = runReport(run, samples.map((s) => ({ ...s, altitude: 206.90000915527344 })))!;
    expect(stuck).toMatchObject({ hasHeight: false, heightStuck: true, slopePct: null, heightRangeM: null });
    expect(stuck.durationS).toBe(run.result.elapsedS);
    // Moving before the run, then stuck during it.
    const midway = samples.map((s) => ({ ...s, altitude: s.t < run.result.startT! ? s.altitude : 206.9 }));
    expect(runReport(run, midway)!.slopePct).toBeNull();
    // One repeated reading is not a stuck phone.
    const repeat = samples.map((s, i) => ({ ...s, altitude: samples[i - (i % 2)].altitude }));
    expect(runReport(run, repeat)).toMatchObject({ hasHeight: true, heightStuck: false });
  });
  it('shows slope in whole percent', () => {
    expect([3.05, -1.4, 0.2, -0.2].map(fmtSlope)).toEqual(['≈ +3%', '≈ −1%', '≈ 0%', '≈ 0%']);
  });
  it('compares splits with the personal best', () => {
    const a = makeRun('0-100', 3, 0), b = makeRun('0-100', 2.5, 0);
    const rep = withDeltas(runReport(b.run, b.samples)!, runReport(a.run, a.samples));
    expect(rep.splits[0].items.every((s) => s.deltaS! > 0)).toBe(true);
  });
  it('picks round axes with four steps', () => {
    expect(niceRange(100, 200)).toEqual({ min: 100, max: 200, step: 25 });
    expect(niceRange(-0.5, 1.5)).toEqual({ min: -0.5, max: 1.5, step: 0.5 });
  });
  it('ranks best runs and leaves out invalid ones', () => {
    const a = makeRun('0-100', 3, 0, 0, 'a').run, b = makeRun('0-100', 2.5, 0, 0, 'b').run, c = makeRun('0-100', 4, 0, 0, 'c').run;
    c.result.quality.grade = 'invalid';
    expect(bestRuns([b, c, a], '0-100').map((r) => r.id)).toEqual(['a', 'b']);
  });
});

/** Laps of a circle at constant speed per lap. Every circle starts at the same line, whatever its radius. */
function session(id: string, lapTimes: number[], radius: number, startedAt: number, lat0 = 51.5): TrackSession {
  const points: TrackPoint[] = [], laps: TrackSession['laps'] = [];
  const total = lapTimes.reduce((a, b) => a + b, 0);
  const ends = lapTimes.map((_, i) => lapTimes.slice(0, i + 1).reduce((a, b) => a + b, 0));
  const centre = destination(lat0, -0.12, 0, radius);
  for (let t = -2; t <= total + 2; t++) {
    const k = Math.min(lapTimes.length - 1, Math.max(0, ends.findIndex((e) => t < e) < 0 ? lapTimes.length - 1 : ends.findIndex((e) => t < e)));
    const s = k ? ends[k - 1] : 0, f = (t - s) / lapTimes[k];
    const [lat, lon] = destination(centre[0], centre[1], 180 - f * 360, radius);
    points.push({ t: startedAt + t * 1000, lat, lon, speed: (2 * Math.PI * radius) / lapTimes[k], accuracy: 3, altitude: 50 + 5 * Math.sin(f * 2 * Math.PI) });
  }
  lapTimes.forEach((timeS, i) => laps.push({ n: i + 1, timeS, startT: startedAt + (ends[i] - timeS) * 1000, endT: startedAt + ends[i] * 1000, estimated: true }));
  return { id, name: id, startedAt, endedAt: startedAt + total * 1000, gate: { lat: lat0, lon: -0.12, heading: 90, widthM: 30 }, finish: null, laps, points, bestLapS: Math.min(...lapTimes) };
}

describe('lap report and track records', () => {
  it('measures a lap and splits it by distance', () => {
    const s = session('a', [60, 55], 200, T0);
    expect(lapLength(s.points, s.laps[0])!).toBeGreaterThan(2 * Math.PI * 200 * 0.99);
    const rep = lapReport(s.points, s.laps[0], gpsGSeries(s.points), false, lapPath(s.points, s.laps[1]))!;
    const items = rep.splits[0].items;
    expect(items.map((x) => x.label)).toEqual(['200 m', '400 m', '600 m', '800 m', '1000 m', '1200 m', 'Full lap']);
    expect(items[2].timeS).toBeCloseTo((60 * 600) / (2 * Math.PI * 200), 0);
    expect(items[6].deltaS).toBeCloseTo(5, 5);
    expect(rep.heightRangeM!).toBeGreaterThan(8);
    expect(lapPath(s.points, { startT: T0 - 99_000, endT: T0 })).toBeNull();
  });
  it('has no height change for a lap with a stuck height', () => {
    const s = session('a', [60], 200, T0);
    s.points.forEach((p) => { p.altitude = 206.9; });
    expect(lapReport(s.points, s.laps[0], [], false)).toMatchObject({ heightStuck: true, heightRangeM: null, slopePct: null });
  });
  it('keeps one PB per track and layout', () => {
    const groups = groupTracks([
      session('a', [60, 55], 200, T0), session('b', [58, 53], 200, T0 + 1e7),
      session('short', [30], 100, T0 + 2e7), // same line, half the length
      session('far', [40], 200, T0 + 3e7, 51.6),
    ].map(summarizeSession));
    expect(groups).toHaveLength(3);
    const main = groups.find((g) => g.sessionIds.includes('a'))!;
    expect(main.laps.map((l) => l.timeS)).toEqual([53, 55, 58, 60]);
    expect(main.laps[0].sessionId).toBe('b');
    expect(findTrack(groups, main, 2 * Math.PI * 100)!.laps[0].timeS).toBe(30);
  });
  it('does not mix a sprint with a circuit on the same start line', () => {
    const a = session('a', [60], 200, T0), b = { ...session('b', [50], 200, T0 + 1e7), finish: { lat: 51.51, lon: -0.12, heading: 90, widthM: 30 } };
    expect(groupTracks([a, b].map(summarizeSession))).toHaveLength(2);
  });

  describe('saved', () => {
    beforeEach(() => db.trackSessions.clear());
    it('names a track across its sessions', async () => {
      await db.trackSessions.bulkPut([session('a', [60], 200, T0), session('b', [58], 200, T0 + 1e7)]);
      await renameTrack(groupTracks(await getTrackSummaries())[0].sessionIds, ' Home circuit ');
      const g = groupTracks(await getTrackSummaries());
      expect(g).toHaveLength(1);
      expect(g[0].name).toBe('Home circuit');
      expect((await db.trackSessions.get('b'))!.points.length).toBeGreaterThan(50);
    });
  });
});
