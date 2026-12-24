/**
 * Best laps per track. A track is recognised by its start (and finish) line and by lap length, so a short and a
 * long layout that share a start line keep separate personal bests. Records are always worked out from the saved
 * sessions: nothing extra to back up, and deleting a session with a bad lap also removes that lap's record.
 */
import type { TrackGate, TrackSession } from '../types';
import type { CrewCar } from './crew';
import { lapLength } from './driveReport';
import { angleDiff, haversine } from './geo';

export interface TrackLines { gate: TrackGate; finish: TrackGate | null }
export interface LapSummary { n: number; timeS: number; at: number; lenM: number | null }
export interface SessionSummary extends TrackLines { id: string; startedAt: number; trackName: string; laps: LapSummary[]; car?: CrewCar }
export interface LapRecord extends LapSummary { sessionId: string; car?: CrewCar }
export interface TrackGroup extends TrackLines {
  key: string;
  name: string;
  /** Average lap length (m), null when unknown. */
  lenM: number | null;
  /** Every lap on this track, fastest first. */
  laps: LapRecord[];
  sessionIds: string[];
  lastAt: number;
}

const LINE_MATCH_M = 40;

function sameLine(a: TrackGate, b: TrackGate): boolean {
  if (haversine(a.lat, a.lon, b.lat, b.lon) > LINE_MATCH_M) return false;
  const d = Math.abs(angleDiff(a.heading, b.heading));
  // Lines drawn on the map have no fixed driving direction, so only their angle is compared.
  return a.anyDirection || b.anyDirection ? Math.min(d, 180 - d) < 50 : d < 50;
}
export function sameLines(a: TrackLines, b: TrackLines): boolean {
  if (!a.finish !== !b.finish) return false;
  return sameLine(a.gate, b.gate) && (!a.finish || !b.finish || sameLine(a.finish, b.finish));
}
/** Within 10 % (at least 15 m, for short sprints). An unknown length matches anything. */
export function sameLength(a: number | null, b: number | null): boolean {
  return a == null || b == null || Math.abs(a - b) <= Math.max(15, 0.1 * Math.max(a, b));
}

export function summarizeSession(s: TrackSession): SessionSummary {
  return {
    id: s.id, startedAt: s.startedAt, trackName: s.trackName ?? '', gate: s.gate, finish: s.finish ?? null,
    ...(s.car && { car: s.car }),
    laps: s.laps.map((l) => ({ n: l.n, timeS: l.timeS, at: l.endT, lenM: lapLength(s.points, l) })),
  };
}

/** Group every saved lap by track, most recently driven track first. */
export function groupTracks(sessions: SessionSummary[]): TrackGroup[] {
  const groups: TrackGroup[] = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    for (const l of s.laps) {
      let g = groups.find((x) => sameLines(x, s) && sameLength(x.lenM, l.lenM));
      if (!g) {
        g = { key: `${s.id}:${l.n}`, name: '', lenM: null, laps: [], sessionIds: [], lastAt: 0, gate: s.gate, finish: s.finish };
        groups.push(g);
      }
      g.laps.push({ ...l, sessionId: s.id, ...(s.car && { car: s.car }) });
      const lens = g.laps.map((x) => x.lenM).filter((x): x is number => x != null);
      g.lenM = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : null;
      if (!g.sessionIds.includes(s.id)) g.sessionIds.push(s.id);
      if (s.trackName) g.name = s.trackName;
      g.lastAt = Math.max(g.lastAt, l.at);
    }
  }
  for (const g of groups) g.laps.sort((a, b) => a.timeS - b.timeS || a.at - b.at);
  return groups.sort((a, b) => b.lastAt - a.lastAt);
}

/** The track these lines belong to. Without a lap length yet, the most recently driven layout. */
export function findTrack(groups: TrackGroup[], lines: TrackLines, lenM: number | null = null): TrackGroup | null {
  return groups.find((g) => sameLines(g, lines) && sameLength(g.lenM, lenM)) ?? null;
}
export const trackOfLap = (groups: TrackGroup[], sessionId: string, n: number) =>
  groups.find((g) => g.laps.some((l) => l.sessionId === sessionId && l.n === n)) ?? null;

export function trackLabel(g: TrackGroup): string {
  return g.name || (g.finish ? 'Sprint' : 'Circuit');
}
export function fmtTrackLength(m: number | null): string {
  return m == null ? '' : m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
