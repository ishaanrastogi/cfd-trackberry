/** Crew accounts and leaderboard: the rules that don't need the network (who can be ranked, and in what order). */
import type { PerformanceRun, QualityGrade, TrackGate, TrackSession } from '../types';
import type { LapRecord, TrackGroup, TrackLines } from './trackRecords';
import { sameLength, sameLines } from './trackRecords';
import { lapPoints } from './laps';

/** In order of tune. The values are stored with every car and result, so never rename one. firestore.rules lists them too. */
export const BUILDS = [
  { value: 'stock', label: 'Stock' },
  { value: 'stage1', label: 'Stage 1' },
  { value: 'stage1plus', label: 'Stage 1+' },
  { value: 'stage1half', label: 'Stage 1.5' },
  { value: 'stage2', label: 'Stage 2' },
  { value: 'stage2plus', label: 'Stage 2+' },
  { value: 'stage3', label: 'Stage 3' },
  { value: 'stage3plus', label: 'Stage 3+' },
  { value: 'stage4', label: 'Stage 4' },
  { value: 'stage4plus', label: 'Stage 4+' },
  { value: 'other', label: 'Other modified' },
] as const;
export type Build = (typeof BUILDS)[number]['value'];
export const buildLabel = (b: Build) => BUILDS.find((x) => x.value === b)?.label ?? b;

export interface CrewCar { id: string; make: string; model: string; build: Build; bhp?: number; torqueNm?: number; weightKg?: number }
export interface CrewProfile { username: string; cars: CrewCar[]; joinedAt: number; invite?: string }
export interface CrewMember extends CrewProfile { uid: string }
export interface CrewTrack { id: string; name: string; gate: TrackGate; finish: TrackGate | null; lenM: number | null }
export interface CrewResult {
  uid: string;
  username: string;
  /** `test-<test id>` or `track-<track id>`. */
  board: string;
  timeS: number;
  /** When the run was driven. */
  at: number;
  quality: 'good' | 'fair';
  uncertaintyS: number | null;
  /** Null when slope wasn't measured. Older entries can hold exactly 0 instead: see slopeMeasured. */
  slopePct: number | null;
  /** A copy, so a later upgrade doesn't change an old time. */
  car: CrewCar;
  closedVenue: true;
  sharedAt: number;
}

export const testBoard = (testId: string) => `test-${testId}`;
export const trackBoard = (trackId: string) => `track-${trackId}`;
/** One entry per person, board, car and build: a Stage 2 time never overwrites the Stage 1 time. */
export const resultId = (r: Pick<CrewResult, 'uid' | 'board' | 'car'>) => `${r.uid}_${r.board}_${r.car.id}_${r.car.build}`;
export const carName = (c: CrewCar) => `${c.make} ${c.model}`;

/** Times shared before stuck heights were spotted carry a slope of exactly 0, which a real measurement never gives. */
export const slopeMeasured = (pct: number | null): pct is number => pct != null && pct !== 0;

/** Steeper than this downhill, the hill is doing part of the work. */
export const MAX_DOWNHILL_PCT = -1;

export interface Eligible { timeS: number; at: number; quality: 'good' | 'fair'; uncertaintyS: number | null; slopePct: number | null }
export type Verdict = { ok: true; entry: Eligible } | { ok: false; reason: string };

/** When a run was driven, in whole milliseconds. Recorded times fall between two GPS points, and firestore.rules takes only whole numbers. */
export const drivenAt = (t: number) => Math.round(t);

const isRankable = (g: QualityGrade): g is 'good' | 'fair' => g === 'good' || g === 'fair';

export function judgeRun(run: PerformanceRun, slopePct: number | null): Verdict {
  const r = run.result;
  if (!r.completed || r.elapsedS == null) return { ok: false, reason: 'not finished' };
  if (!isRankable(r.quality.grade)) return { ok: false, reason: 'weak GPS' };
  if (slopePct != null && slopePct < MAX_DOWNHILL_PCT) return { ok: false, reason: 'downhill' };
  return { ok: true, entry: { timeS: r.elapsedS, at: drivenAt(run.startedAt), quality: r.quality.grade, uncertaintyS: r.uncertaintyS ?? null, slopePct } };
}

/** Laps have no saved grade, so it comes from the GPS points of the lap. */
export function lapQuality(session: Pick<TrackSession, 'points'>, lap: { startT: number; endT: number }): QualityGrade {
  const pts = lapPoints(session.points, lap as TrackSession['laps'][number]);
  if (pts.length < 5) return 'invalid';
  const acc = pts.reduce((s, p) => s + p.accuracy, 0) / pts.length;
  let gap = 0;
  for (let i = 1; i < pts.length; i++) gap = Math.max(gap, (pts[i].t - pts[i - 1].t) / 1000);
  if (acc <= 10 && gap <= 2.5) return 'good';
  if (acc <= 20 && gap <= 5) return 'fair';
  return 'poor';
}

/** Fastest-first candidates in, the first one that may be ranked out, plus why a quicker one was passed over. */
export async function pickBest<T>(fastestFirst: T[], judge: (x: T) => Promise<Verdict> | Verdict): Promise<{ entry: Eligible | null; skipped: string | null }> {
  let skipped: string | null = null;
  for (const x of fastestFirst) {
    const v = await judge(x);
    if (v.ok) return { entry: v.entry, skipped };
    skipped ??= v.reason;
  }
  return { entry: null, skipped };
}

/** The approved track these laps were driven on. Compared on the phone, so nobody's own start line is uploaded. */
export function matchCrewTrack(tracks: CrewTrack[], group: TrackLines & { lenM: number | null }): CrewTrack | null {
  return tracks.find((t) => sameLines(t, group) && sameLength(t.lenM, group.lenM)) ?? null;
}
/** Laps from every group that matches the approved track, fastest first. */
export function lapsOnTrack(groups: TrackGroup[], track: CrewTrack): LapRecord[] {
  return groups.filter((g) => matchCrewTrack([track], g)).flatMap((g) => g.laps).sort((a, b) => a.timeS - b.timeS);
}

export interface Ranked extends CrewResult { rank: number; gapS: number }
/** Fastest first. Equal times (as shown, to 1/100 s) share a rank; the earlier run is listed first. */
export function rankResults(results: CrewResult[], build: Build | 'all' = 'all'): Ranked[] {
  const rows = results.filter((r) => build === 'all' || r.car.build === build).sort((a, b) => a.timeS - b.timeS || a.at - b.at);
  const cs = (s: number) => Math.round(s * 100);
  const out: Ranked[] = [];
  rows.forEach((r, i) => {
    const prev = out[i - 1];
    out.push({ ...r, rank: prev && cs(prev.timeS) === cs(r.timeS) ? prev.rank : i + 1, gapS: r.timeS - rows[0].timeS });
  });
  return out;
}

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export function usernameProblem(name: string): string | null {
  return USERNAME_RE.test(name) ? null : 'Use 3 to 16 letters, numbers or underscores for the username.';
}
/** Accepts the code however it was typed: spaces, dashes, lower case. */
export const cleanInvite = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const showInvite = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;
// No 0/O or 1/I/L: these get read out and typed on phones.
const INVITE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newInviteCode(): string {
  let out = '';
  while (out.length < 10) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < INVITE_CHARS.length * 8 && out.length < 10) out += INVITE_CHARS[b % INVITE_CHARS.length];
    }
  }
  return out;
}

export interface CarForm { id: string; make: string; model: string; build: Build | ''; bhp: string; torqueNm: string; weightKg: string }
export function carFromForm(f: CarForm): { car: CrewCar } | { problem: string } {
  const make = f.make.trim(), model = f.model.trim();
  if (!make || !model) return { problem: 'Enter the make and model.' };
  if (!f.build) return { problem: 'Choose stock or how it is modified.' };
  const car: CrewCar = { id: f.id, make: make.slice(0, 30), model: model.slice(0, 40), build: f.build };
  for (const [key, label, max] of [['bhp', 'bhp', 3000], ['torqueNm', 'torque', 5000], ['weightKg', 'weight', 10000]] as const) {
    if (!f[key].trim()) continue;
    const n = Number(f[key].replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0 || n > max) return { problem: `Check the ${label}. It should be a number up to ${max}.` };
    car[key] = n;
  }
  return { car };
}
