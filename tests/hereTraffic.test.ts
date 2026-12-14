import { describe, expect, it } from 'vitest';
import { flowTileUrl, hasIncidentTiles, isTrafficConfigured, parseHereIncident, providerName, type TrafficConfig } from '../src/services/traffic';

const here: TrafficConfig = { provider: 'here', key: 'abc 123', proxyUrl: '', version: 'v1' };
const tomtom: TrafficConfig = { provider: 'tomtom', key: 'k', proxyUrl: '', version: 'v1' };

describe('HERE traffic', () => {
  it('builds HERE flow tile URLs with the key', () => {
    const url = flowTileUrl(here, 42);
    expect(url).toBe('https://traffic.maps.hereapi.com/v3/flow/mc/{z}/{x}/{y}/png8?size=256&r=42&apiKey=abc%20123');
  });

  it('keeps TomTom URLs unchanged', () => {
    expect(flowTileUrl(tomtom, 1)).toContain('api.tomtom.com/traffic/map/4/tile/flow/');
    expect(flowTileUrl({ key: 'k', proxyUrl: '', version: 'v1' }, 1)).toContain('api.tomtom.com');
  });

  it('needs a key for HERE (the TomTom proxy does not count)', () => {
    expect(isTrafficConfigured({ ...here, key: '', proxyUrl: 'https://proxy.example' })).toBe(false);
    expect(isTrafficConfigured(here)).toBe(true);
    expect(providerName(here)).toBe('HERE');
    expect(hasIncidentTiles(here)).toBe(false);
    expect(hasIncidentTiles(tomtom)).toBe(true);
  });

  it('parses a HERE v7 incident', () => {
    const i = parseHereIncident({
      location: { description: { value: 'A1 northbound' }, length: 820, shape: { links: [{ points: [{ lat: 51.5, lng: -0.12 }, { lat: 51.51, lng: -0.12 }] }] } },
      incidentDetails: { id: 'x1', type: 'accident', criticality: 'critical', roadClosed: false, description: { value: 'Crash, two lanes blocked' }, startTime: '2026-12-14T08:00:00Z', entryTime: '2026-12-14T08:05:00Z' },
    }, 0);
    expect(i).toMatchObject({ id: 'x1', category: 'Accident', magnitude: 3, description: 'Crash, two lanes blocked', from: 'A1 northbound', lengthM: 820, coordinates: [-0.12, 51.5] });
    const closed = parseHereIncident({ incidentDetails: { type: 'construction', criticality: 'minor', roadClosed: true } }, 3);
    expect(closed).toMatchObject({ id: 'here_3', category: 'Road works · road closed', magnitude: 3, coordinates: null });
  });
});
