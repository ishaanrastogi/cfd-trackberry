import { beforeEach, describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from '../build/lockedApp';
import { createBackup, restoreBackup, safeSettings } from '../src/database/backup';
import { db } from '../src/database/db';
import { DEFAULT_SETTINGS } from '../src/hooks/settings';
import { toCsv } from '../src/utils/csv';

const trip = { id: 't1', name: 'Track day', startedAt: 1 } as never;

describe('backups', () => {
  beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

  it('leave API keys out, keep everything else, and leave the phone as it was', async () => {
    const app = { ...DEFAULT_SETTINGS, groqKey: 'secret1', tomtomKey: 'secret2', hereKey: 'secret3', maptilerKey: 'secret4', novaAddress: 'Sam' };
    await db.settings.bulkPut([{ key: 'app', value: app }, { key: 'novaMemory', value: { facts: ['Drives a BMW'] } }]);
    await db.trips.put(trip);
    const file = JSON.stringify(await createBackup());
    expect(file).not.toMatch(/secret\d/);
    expect(file).toContain('Sam');
    expect(file).toContain('Drives a BMW');
    expect(file).toContain('Track day');
    expect((await db.settings.get('app'))?.value).toEqual(app);
  });

  it('made before this change still restore, keys included', async () => {
    await db.settings.put({ key: 'app', value: { ...DEFAULT_SETTINGS } });
    await db.trips.put(trip);
    const old = await createBackup();
    old.data.settings = [{ key: 'app', value: { ...DEFAULT_SETTINGS, groqKey: 'mine' } }];
    await db.trips.clear();
    await restoreBackup(old);
    expect(await db.trips.count()).toBe(1);
    expect(safeSettings((await db.settings.get('app'))!.value, DEFAULT_SETTINGS).groqKey).toBe('mine');
  });

  it('take every normal setting, but not a proxy, unknown or broken ones', () => {
    const { trafficProxyUrl: _p, ...normal } = { ...DEFAULT_SETTINGS, trackLayout: { start: {}, finish: null, savedAt: 1 } };
    expect(safeSettings({ ...normal, trafficProxyUrl: 'https://evil.example' }, DEFAULT_SETTINGS)).toEqual(normal);
    expect(safeSettings({ tomtomKey: 5, novaThresholdsKmh: 'x', constructor: 'x', other: 1 }, DEFAULT_SETTINGS)).toEqual({});
    expect(safeSettings(null, DEFAULT_SETTINGS)).toEqual({});
  });
});

it('spreadsheet exports never contain a live formula, and numbers stay numbers', () => {
  expect(toCsv([{ a: '=HYPERLINK("x")', b: '-1.25', c: -3, d: 'Home - work' }])).toBe('a,b,c,d\n"\'=HYPERLINK(""x"")",-1.25,-3,Home - work\n');
});

it('the page policy allows only fingerprinted scripts', () => {
  const p = contentSecurityPolicy(['a()', 'b()']);
  const scripts = p.split('; ').find((x) => x.startsWith('script-src'))!;
  expect(scripts.match(/'sha256-[A-Za-z0-9+/]{43}='/g)).toHaveLength(2);
  expect(scripts).not.toMatch(/unsafe|https:|\*/);
});
