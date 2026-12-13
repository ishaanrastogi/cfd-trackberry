import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type Map as MLMap } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../services/maplibreSetup';
import { useSettings } from '../hooks/settings';
import { styleUrl, brightenDarkMap } from '../services/mapStyles';

export interface RoutePoint { lat: number; lon: number; speed: number; segment?: number; /** Reached after a background gap: draw a dashed line to it. */ gapFill?: string }

/** Recorded route, coloured by recorded speed (m/s). */
export interface GateLine { lat: number; lon: number; heading: number; widthM: number }

/** End points of a start/finish line: perpendicular to the driving direction, centred on the gate. */
export function gateEnds(g: GateLine): [[number, number], [number, number]] {
  const h = (g.heading * Math.PI) / 180;
  const half = g.widthM / 2;
  // perpendicular unit vector (east, north) to heading (sin h, cos h)
  const pe = Math.cos(h), pn = -Math.sin(h);
  const dLat = (m: number) => (m / 6371008.8) * (180 / Math.PI);
  const dLon = (m: number) => dLat(m) / Math.cos((g.lat * Math.PI) / 180);
  return [[g.lon - dLon(pe * half), g.lat - dLat(pn * half)], [g.lon + dLon(pe * half), g.lat + dLat(pn * half)]];
}

export function RouteMap({ points, height = 260, gate, finish, legend, onTilesError }: { points: RoutePoint[]; height?: number; gate?: GateLine; finish?: GateLine | null; legend?: string; onTilesError?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const { settings, maptilerKey, resolvedTheme } = useSettings();
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!host.current || points.length < 1) return;
    let map: MLMap;
    try {
      map = new maplibregl.Map({ container: host.current, style: styleUrl(settings.mapStyle, maptilerKey, resolvedTheme), center: [points[0].lon, points[0].lat], zoom: 13, attributionControl: { compact: true }, dragRotate: false });
    } catch (e) {
      setErr(`Map unavailable: ${(e as Error).message}`);
      return;
    }
    // Laps: stretch colours over the lap's own slowest..fastest speed so corners vs straights stand out.
    const maxV = Math.max(1, ...points.map((p) => p.speed));
    const minV = gate ? Math.min(...points.map((p) => p.speed)) : 0;
    const span = Math.max(0.5, maxV - minV);
    map.on('style.load', () => brightenDarkMap(map, settings.mapStyle, resolvedTheme));
    map.on('load', () => {
      const features: GeoJSON.Feature[] = [];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if ((a.segment ?? 0) !== (b.segment ?? 0)) continue; // do not draw across pauses / gaps
        features.push({ type: 'Feature', properties: { v: ((a.speed + b.speed) / 2 - minV) / span }, geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } });
      }
      const gaps: GeoJSON.Feature[] = [];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (b.gapFill) gaps.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } });
      }
      if (gaps.length) {
        map.addSource('gap', { type: 'geojson', data: { type: 'FeatureCollection', features: gaps } });
        map.addLayer({ id: 'gap', type: 'line', source: 'gap', paint: { 'line-color': resolvedTheme === 'light' ? '#52525b' : '#d4d4d8', 'line-width': 3, 'line-opacity': 0.8, 'line-dasharray': [1.5, 1.5] } });
      }
      map.addSource('r', { type: 'geojson', data: { type: 'FeatureCollection', features } });
      map.addLayer({ id: 'r', type: 'line', source: 'r', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
        'line-width': 4,
        'line-color': ['interpolate', ['linear'], ['get', 'v'], 0, '#38bdf8', 0.5, '#f5b83d', 1, '#ff5a1f'],
      } });
      const b = new maplibregl.LngLatBounds();
      points.forEach((p) => b.extend([p.lon, p.lat]));
      if (gate) {
        const ends = gateEnds(gate);
        map.addSource('gate', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ends } } });
        map.addLayer({ id: 'gate-casing', type: 'line', source: 'gate', paint: { 'line-color': '#000000', 'line-width': 9 } });
        map.addLayer({ id: 'gate', type: 'line', source: 'gate', paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-dasharray': [1, 1] } });
        const el = document.createElement('div');
        el.className = 'gate-flag';
        el.textContent = finish ? 'START' : 'S/F';
        new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([gate.lon, gate.lat]).addTo(map);
        ends.forEach((c) => b.extend(c));
        if (finish) {
          const fe = gateEnds(finish);
          map.addSource('finish', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: fe } } });
          map.addLayer({ id: 'finish-casing', type: 'line', source: 'finish', paint: { 'line-color': '#000000', 'line-width': 9 } });
          map.addLayer({ id: 'finish', type: 'line', source: 'finish', paint: { 'line-color': '#ef4444', 'line-width': 5 } });
          const fl = document.createElement('div');
          fl.className = 'gate-flag gate-flag-finish';
          fl.textContent = 'FINISH';
          new maplibregl.Marker({ element: fl, anchor: 'bottom' }).setLngLat([finish.lon, finish.lat]).addTo(map);
          fe.forEach((c) => b.extend(c));
        }
      } else {
        const s = points[0], e = points[points.length - 1];
        new maplibregl.Marker({ color: '#2dd4a3' }).setLngLat([s.lon, s.lat]).addTo(map);
        new maplibregl.Marker({ color: '#f87171' }).setLngLat([e.lon, e.lat]).addTo(map);
      }
      map.fitBounds(b, { padding: 40, duration: 0, maxZoom: 17 });
    });
    map.on('error', (ev: maplibregl.ErrorEvent & { sourceId?: string }) => { if (!ev.sourceId) { setErr('Map tiles could not be loaded (offline?). Route data is still saved.'); onTilesError?.(); } });
    return () => map.remove();
  }, [points, settings.mapStyle, maptilerKey, resolvedTheme, gate, finish]);

  if (!points.length) return <div className="card muted small">No GPS points recorded.</div>;
  return (
    <div style={{ position: 'relative', height, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {legend && (
        <div className="map-legend">
          <span>Slow</span><span className="map-legend-bar" /><span>Fast</span><b className="num">{legend}</b>
        </div>
      )}
      {err && <div className="banner warn" style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}>{err}</div>}
    </div>
  );
}
