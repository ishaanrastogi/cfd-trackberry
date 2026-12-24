/**
 * "Export my data": zip files with CSV, JSON and Excel (.xlsx) for every trip, track session and test run.
 * Everything is built on the phone (no server). The .xlsx files are written directly (an .xlsx is itself a
 * zip of XML files), so no spreadsheet library is needed.
 */
import { carWithBuild } from '../utils/cars';
import { zipSync, strToU8 } from 'fflate';
import { db } from '../database/db';
import { getRunSamples, getTripSamples } from '../database/repo';
import { toCsv } from '../utils/csv';
import { buildTelemetry, motionSensorRows, speedInterpolator } from '../utils/trackTelemetry';
import type { PerformanceRun, RunSample, TrackSession, Trip, TripSample } from '../types';

type Cell = string | number | boolean | null | undefined;
type Files = Record<string, Uint8Array>;
export interface Sheet { name: string; rows: Cell[][] }

// ---------------- XLSX writer ----------------

const xmlEsc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
  // XML 1.0 forbids most control characters.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetXml(rows: Cell[][]): string {
  const widths: number[] = [];
  rows.slice(0, 200).forEach((r) => r.forEach((v, i) => { widths[i] = Math.min(48, Math.max(widths[i] ?? 8, String(v ?? '').length + 2)); }));
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    if (v == null || v === '') return '';
    const ref = `${colName(ci)}${ri + 1}`;
    const style = ri === 0 ? ' s="1"' : '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c r="${ref}" t="b"${style}><v>${v ? 1 : 0}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEsc(String(v))}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
}

export function makeXlsx(sheets: Sheet[]): Uint8Array {
  const used = new Set<string>();
  const names = sheets.map((s, i) => {
    let n = s.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || `Sheet${i + 1}`;
    while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${i + 1}`;
    used.add(n.toLowerCase());
    return n;
  });
  const files: Files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s.rows)); });
  return zipSync(files, { level: 6 });
}

/** Rows of objects → header row + value rows (same columns as the CSV). */
function table(rows: Record<string, Cell>[]): Cell[][] {
  if (!rows.length) return [['(no data)']];
  const cols = Object.keys(rows[0]);
  return [cols, ...rows.map((r) => cols.map((c) => r[c]))];
}
const kv = (pairs: [string, Cell][]): Cell[][] => [['Field', 'Value'], ...pairs];

// ---------------- Per-item files ----------------

const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString() : '');
const r3 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 1000) / 1000);
const kmh = (ms: number | null | undefined) => (ms == null ? null : Math.round(ms * 3.6 * 100) / 100);
function stamp(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
const safe = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'item';
const local = (t: number) => new Date(t).toLocaleString();

export function tripFolder(trip: Trip) { return `${stamp(trip.startedAt)}_${safe(trip.name)}`; }

function tripFiles(trip: Trip, samples: TripSample[]): Files {
  const points = samples.map((s) => ({
    time_iso: iso(s.t), lat: s.lat, lon: s.lon, accuracy_m: r3(s.accuracy), speed_kmh: kmh(s.speed), filtered_speed_kmh: kmh(s.filteredSpeed),
    speed_source: s.speedSource, heading_deg: s.heading ?? null, distance_m: r3(s.cumDistance), segment: s.segment, after_gap: s.afterGap, estimated_gap: s.gapFill ?? null,
  }));
  const summary: [string, Cell][] = [
    ['Type', 'Trip'], ['Name', trip.name], ['Started', local(trip.startedAt)], ['Ended', local(trip.endedAt)],
    ['Distance (km)', r3(trip.distanceM / 1000)], ['Time (s, pauses excluded)', Math.round(trip.durationS)],
    ['Average speed (km/h)', kmh(trip.avgSpeed)], ['Top speed (km/h)', kmh(trip.maxSpeed)], ['GPS points', trip.sampleCount], ['Signal gaps', trip.gapCount], ['Estimated while app in background (km)', r3((trip.estimatedM ?? 0) / 1000)], ['Notes', trip.notes],
  ];
  return {
    'gps-points.csv': strToU8(toCsv(points)),
    'trip.json': strToU8(JSON.stringify({ app: 'CFD TRACKBERRY', type: 'trip', trip, samples: samples.map(({ seq: _s, ...x }) => x) }, null, 2)),
    'trip.xlsx': makeXlsx([{ name: 'Summary', rows: kv(summary) }, { name: 'GPS points', rows: table(points) }]),
  };
}

async function trackFiles(s: TrackSession, opts: { pictures?: boolean } = {}): Promise<Files> {
  const best = s.bestLapS;
  const laps = s.laps.map((l) => ({ lap: l.n, time_s: r3(l.timeS), gap_to_best_s: best != null ? r3(l.timeS - best) : null, start_iso: iso(l.startT), end_iso: iso(l.endT), estimated: l.estimated }));
  const points = s.points.map((p) => ({ time_iso: iso(p.t), lat: p.lat, lon: p.lon, speed_kmh: kmh(p.speed), accuracy_m: r3(p.accuracy), altitude_m: r3(p.altitude ?? null) }));
  const tm = buildTelemetry(s);
  const t0 = s.points[0]?.t ?? s.startedAt;
  const telemetry = tm.rows.map((r) => ({
    time_iso: iso(r.t), t_rel_s: r3((r.t - t0) / 1000), lap: r.lap, lap_distance_m: r3(r.lapDistM), session_distance_m: r3(r.sessionDistM),
    lat: r.lat, lon: r.lon, speed_kmh: kmh(r.speed), longitudinal_g: r3(r.lonG), lateral_g: r3(r.latG),
    combined_g: r.lonG != null && r.latG != null ? r3(Math.hypot(r.lonG, r.latG)) : null, g_source: tm.gSource,
  }));
  const motion = s.imu && s.imu.t.length ? motionSensorRows(s.imu, t0, speedInterpolator(s.points)) : [];
  const times = s.laps.map((l) => l.timeS);
  const gPeak = (f: (g: { lon: number; lat: number }) => number) => (tm.g.length ? r3(Math.max(...tm.g.map(f))) : null);
  const summary: [string, Cell][] = [
    ['Type', s.finish ? 'Track session (sprint: start + finish line)' : 'Track session (circuit)'], ['Name', s.name], ['Started', local(s.startedAt)], ['Ended', local(s.endedAt)],
    ['Laps', s.laps.length], ['Best lap (s)', r3(best)], ['Average lap (s)', times.length ? r3(times.reduce((a, b) => a + b, 0) / times.length) : null],
    ['Top speed (km/h)', kmh(s.points.reduce((m, p) => Math.max(m, p.speed), 0))],
    ['Peak acceleration (g)', gPeak((g) => g.lon)], ['Peak braking (g)', gPeak((g) => -g.lon)], ['Peak cornering left (g)', gPeak((g) => -g.lat)], ['Peak cornering right (g)', gPeak((g) => g.lat)],
    ['G-force source', tm.gSource === 'sensors' ? 'Phone motion sensors' : 'Worked out from GPS (no motion-sensor data for this session)'],
    ['Motion samples', motion.length],
    ['Start line lat', s.gate.lat], ['Start line lon', s.gate.lon], ['Finish line lat', s.finish?.lat ?? null], ['Finish line lon', s.finish?.lon ?? null],
  ];
  const pictures = opts.pictures === false ? {} : await (await import('./sessionCharts')).trackSessionPngs(s, tm).catch(() => ({}));
  return {
    'laps.csv': strToU8(toCsv(laps)),
    'gps-points.csv': strToU8(toCsv(points)),
    'telemetry.csv': strToU8(toCsv(telemetry)),
    ...(motion.length ? { 'motion-sensors.csv': strToU8(toCsv(motion)) } : {}),
    'session.json': strToU8(JSON.stringify({ app: 'CFD TRACKBERRY', type: 'track-session', session: s }, null, 2)),
    'session.xlsx': makeXlsx([{ name: 'Summary', rows: kv(summary) }, { name: 'Laps', rows: table(laps) }, { name: 'Telemetry', rows: table(telemetry) }, { name: 'GPS points', rows: table(points) }, ...(motion.length ? [{ name: 'Motion sensors', rows: table(motion) }] : [])]),
    ...pictures,
  };
}

function runFiles(run: PerformanceRun, samples: RunSample[]): Files {
  const r = run.result;
  const t0 = r.startT ?? samples[0]?.t ?? run.startedAt;
  const pts = samples.map((s) => ({ time_iso: iso(s.t), t_rel_s: r3((s.t - t0) / 1000), lat: s.lat, lon: s.lon, accuracy_m: r3(s.accuracy), speed_kmh: kmh(s.speed), speed_source: s.speedSource, heading_deg: s.heading ?? null, altitude_m: r3(s.altitude ?? null) }));
  const splits = r.splits.map((s) => ({ split: s.label, time_s: r3(s.elapsedS), estimated: s.estimated }));
  const summary: [string, Cell][] = [
    ['Type', 'Performance run'], ['Test', run.testName], ['Date', local(run.startedAt)], ['Mode', run.mode], ['Completed', r.completed], ['Failure reason', r.failureReason ?? ''],
    ['Time (s)', r3(r.elapsedS)], ['Trap speed (km/h)', r3(r.trapSpeedKmh)], ['Start speed (km/h)', r3(r.startSpeedKmh)], ['End speed (km/h)', r3(r.endSpeedKmh)],
    ['Distance (m)', r3(r.distanceM)], ['Peak speed (km/h)', r3(r.peakSpeedKmh)], ['Average accel (g)', r.avgAccelMs2 != null ? r3(r.avgAccelMs2 / 9.80665) : null], ['Peak accel (g)', r.peakAccelMs2 != null ? r3(r.peakAccelMs2 / 9.80665) : null],
    ['GPS quality', `${r.quality.grade} (${r.quality.score}/100)`],
    ['Timing method', r.fusion?.mode === 'fused' ? 'GPS + motion sensors' : r.fusion?.mode === 'interpolated' ? 'Between GPS points' : r.fusion ? 'Sensor-refined' : 'GPS samples'],
    ['Error range (± s)', r.uncertaintyS ?? null], ['GPS-only time (s)', r3(r.fusion?.gpsElapsedS ?? null)],
    ['Motion samples', run.imu ? run.imu.t.length : 0], ['Notes', run.notes],
  ];
  const motion = run.imu ? motionRows(run, t0) : [];
  return {
    'gps-samples.csv': strToU8(toCsv(pts)),
    ...(splits.length ? { 'splits.csv': strToU8(toCsv(splits)) } : {}),
    ...(motion.length ? { 'motion-sensors.csv': strToU8(toCsv(motion)) } : {}),
    'run.json': strToU8(JSON.stringify({ app: 'CFD TRACKBERRY', type: 'run', run, samples: samples.map(({ seq: _s, ...x }) => x) }, null, 2)),
    'run.xlsx': makeXlsx([{ name: 'Summary', rows: kv(summary) }, { name: 'Splits', rows: table(splits) }, { name: 'GPS samples', rows: table(pts) }, ...(motion.length ? [{ name: 'Motion sensors', rows: table(motion) }] : [])]),
  };
}

/** Motion-sensor rows: horizontal acceleration in the phone frame (m/s²) and along the car's forward axis. */
function motionRows(run: PerformanceRun, t0: number) {
  const m = run.imu!;
  const f = m.forward;
  return m.t.map((dt, i) => ({
    time_iso: iso(m.t0 + dt), t_rel_s: r3((m.t0 + dt - t0) / 1000),
    ax_ms2: m.hx[i], ay_ms2: m.hy[i], az_ms2: m.hz[i],
    forward_ms2: f ? r3(m.hx[i] * f[0] + m.hy[i] * f[1] + m.hz[i] * f[2]) : null,
  }));
}

const README = (what: string) => strToU8(`CFD TRACKBERRY data export
Made on ${new Date().toLocaleString()}

${what}

Each folder holds one item:
  *.csv   plain tables (open in Excel, Numbers, Google Sheets)
  *.json  the full raw record, every field (re-usable by other tools)
  *.xlsx  Excel workbook with a Summary tab plus the data tabs

motion-sensors.csv (runs, and track sessions recorded with sensor fusion on) holds the phone's
acceleration in m/s², plus G-force along and across the car once the phone has learned which way is forward.

Track sessions also have:
  telemetry.csv  one row per GPS fix: lap, distance, speed and G-force (longitudinal + lateral)
  charts/*.png   speed by lap, speed over time, lap times, G-force over time, G-G diagram
  maps/*.png     the best lap drawn coloured by speed, and by braking / acceleration
G-force uses the motion sensors when they were recorded, otherwise it is worked out from GPS.

Speeds are in km/h, distances in metres or km, times in seconds. Data comes from phone GPS and motion sensors and is approximate.
`);

const nest = (prefix: string, files: Files): Files => Object.fromEntries(Object.entries(files).map(([k, v]) => [`${prefix}/${k}`, v]));
const zipBlob = (files: Files) => new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' });
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------------- Public API ----------------

export type ExportItem = { kind: 'trip' | 'track' | 'run'; id: string };

/** One item as its own zip. */
export async function exportOne(item: ExportItem): Promise<{ blob: Blob; filename: string }> {
  if (item.kind === 'trip') {
    const trip = await db.trips.get(item.id);
    if (!trip) throw new Error('Trip not found');
    const name = `CFD-Trackberry-trip_${tripFolder(trip)}`;
    return { blob: zipBlob({ [`${name}/README.txt`]: README('One trip.'), ...nest(name, tripFiles(trip, await getTripSamples(trip.id))) }), filename: `${name}.zip` };
  }
  if (item.kind === 'track') {
    const s = await db.trackSessions.get(item.id);
    if (!s) throw new Error('Session not found');
    const name = `CFD-Trackberry-track_${stamp(s.startedAt)}`;
    return { blob: zipBlob({ [`${name}/README.txt`]: README('One track session.'), ...nest(name, await trackFiles(s)) }), filename: `${name}.zip` };
  }
  const run = await db.runs.get(item.id);
  if (!run) throw new Error('Run not found');
  const name = `CFD-Trackberry-run_${stamp(run.startedAt)}_${safe(run.testName)}`;
  return { blob: zipBlob({ [`${name}/README.txt`]: README('One performance run.'), ...nest(name, runFiles(run, await getRunSamples(run.id))) }), filename: `${name}.zip` };
}

/** Everything in one zip: a folder per trip, track session and run, plus an overview workbook. */
export async function exportAll(onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; filename: string; counts: { trips: number; track: number; runs: number } }> {
  const [trips, sessions, runs] = await Promise.all([db.trips.orderBy('startedAt').toArray(), db.trackSessions.orderBy('startedAt').toArray(), db.runs.orderBy('startedAt').toArray()]);
  const realTrips = trips.filter((t) => t.notes !== '__draft__');
  const root = `CFD-Trackberry-export_${stamp(Date.now())}`;
  const files: Files = {};
  const total = realTrips.length + sessions.length + runs.length;
  let done = 0;
  const step = async () => { done++; onProgress?.(done, total); await tick(); };
  for (const t of realTrips) { Object.assign(files, nest(`${root}/trips/${tripFolder(t)}`, tripFiles(t, await getTripSamples(t.id)))); await step(); }
  for (const s of sessions) { Object.assign(files, nest(`${root}/track/${stamp(s.startedAt)}_track-session`, await trackFiles(s))); await step(); }
  for (const r of runs) { Object.assign(files, nest(`${root}/runs/${stamp(r.startedAt)}_${safe(r.testName)}`, runFiles(r, await getRunSamples(r.id)))); await step(); }
  const overview: Sheet[] = [
    { name: 'Trips', rows: table(realTrips.map((t) => ({ name: t.name, started: local(t.startedAt), distance_km: r3(t.distanceM / 1000), time_s: Math.round(t.durationS), avg_kmh: kmh(t.avgSpeed), top_kmh: kmh(t.maxSpeed), folder: `trips/${tripFolder(t)}` }))) },
    { name: 'Track sessions', rows: table(sessions.map((s) => ({ started: local(s.startedAt), car: s.car ? carWithBuild(s.car) : '', laps: s.laps.length, best_lap_s: r3(s.bestLapS), type: s.finish ? 'sprint' : 'circuit', folder: `track/${stamp(s.startedAt)}_track-session` }))) },
    { name: 'Runs', rows: table(runs.map((r) => ({ test: r.testName, car: r.car ? carWithBuild(r.car) : '', date: local(r.startedAt), completed: r.result.completed, time_s: r3(r.result.elapsedS), trap_kmh: r3(r.result.trapSpeedKmh), quality: r.result.quality.grade, folder: `runs/${stamp(r.startedAt)}_${safe(r.testName)}` }))) },
  ];
  files[`${root}/overview.xlsx`] = makeXlsx(overview);
  files[`${root}/README.txt`] = README(`${realTrips.length} trip(s), ${sessions.length} track session(s), ${runs.length} performance run(s).\noverview.xlsx lists everything; open a folder for the full data of one item.`);
  await tick();
  return { blob: zipBlob(files), filename: `${root}.zip`, counts: { trips: realTrips.length, track: sessions.length, runs: runs.length } };
}

/** Can this browser hand the zip to the system share sheet? (iPhone yes; Android Chrome usually not for zip). */
export function canShareFile(blob: Blob, filename: string): boolean {
  try {
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    return !!nav.share && !!nav.canShare?.({ files: [new File([blob], filename, { type: blob.type })] });
  } catch { return false; }
}

export async function shareFile(blob: Blob, filename: string): Promise<boolean> {
  try {
    await navigator.share({ files: [new File([blob], filename, { type: blob.type })], title: 'CFD TRACKBERRY data' });
    return true;
  } catch (e) {
    return (e as Error).name === 'AbortError';
  }
}
