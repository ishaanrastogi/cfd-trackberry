import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type Map as MLMap } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../services/maplibreSetup';
import { useSettings } from '../hooks/settings';
import { styleUrl } from '../services/mapStyles';

export interface RoutePoint { lat: number; lon: number; speed: number; segment?: number }

/** Recorded route, coloured by recorded speed (m/s). */
export function RouteMap({ points, height = 260 }: { points: RoutePoint[]; height?: number }) {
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
    const maxV = Math.max(1, ...points.map((p) => p.speed));
    map.on('load', () => {
      const features: GeoJSON.Feature[] = [];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if ((a.segment ?? 0) !== (b.segment ?? 0)) continue; // do not draw across pauses / gaps
        features.push({ type: 'Feature', properties: { v: (a.speed + b.speed) / 2 / maxV }, geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } });
      }
      map.addSource('r', { type: 'geojson', data: { type: 'FeatureCollection', features } });
      map.addLayer({ id: 'r', type: 'line', source: 'r', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
        'line-width': 4,
        'line-color': ['interpolate', ['linear'], ['get', 'v'], 0, '#38bdf8', 0.5, '#f5b83d', 1, '#ff5a1f'],
      } });
      const s = points[0], e = points[points.length - 1];
      new maplibregl.Marker({ color: '#2dd4a3' }).setLngLat([s.lon, s.lat]).addTo(map);
      new maplibregl.Marker({ color: '#ff5a1f' }).setLngLat([e.lon, e.lat]).addTo(map);
      const b = new maplibregl.LngLatBounds();
      points.forEach((p) => b.extend([p.lon, p.lat]));
      map.fitBounds(b, { padding: 40, duration: 0, maxZoom: 17 });
    });
    map.on('error', (ev: maplibregl.ErrorEvent & { sourceId?: string }) => { if (!ev.sourceId) setErr('Map tiles could not be loaded (offline?). Route data is still saved.'); });
    return () => map.remove();
  }, [points, settings.mapStyle, maptilerKey, resolvedTheme]);

  if (!points.length) return <div className="card muted small">No GPS points recorded.</div>;
  return (
    <div style={{ position: 'relative', height, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {err && <div className="banner warn" style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}>{err}</div>}
    </div>
  );
}
