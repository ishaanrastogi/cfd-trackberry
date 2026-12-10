import { describe, expect, it } from 'vitest';
import { brightenDarkMap } from '../src/services/mapStyles';

const fakeMap = (ids: string[]) => {
  const set: Record<string, unknown> = {};
  return { set, getLayer: (id: string) => (ids.includes(id) ? {} : undefined), setPaintProperty: (id: string, p: string, v: unknown) => { set[`${id}.${p}`] = v; } };
};

describe('clearer dark map', () => {
  it('brightens roads and labels on the dark map in dark mode only', () => {
    const m = fakeMap(['background', 'highway_minor', 'place_city', 'missing_is_fine']);
    brightenDarkMap(m, 'auto', 'dark');
    expect(m.set['highway_minor.line-color']).toBe('#40434b');
    expect(m.set['place_city.text-halo-color']).toBeTruthy();
    const light = fakeMap(['background']);
    brightenDarkMap(light, 'auto', 'light');
    expect(Object.keys(light.set)).toHaveLength(0);
    const street = fakeMap(['background']);
    brightenDarkMap(street, 'standard', 'dark');
    expect(Object.keys(street.set)).toHaveLength(0);
  });
});
