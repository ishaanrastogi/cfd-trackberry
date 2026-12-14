import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type GeoJSONSource, type Map as MLMap, type RasterTileSource } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../services/maplibreSetup';
import type { MapStyleId, ResolvedTheme } from '../types';
import { brightenDarkMap, offlineStyle, styleUrl } from '../services/mapStyles';
import { BETTER_DARK_MODE } from '../services/config';
import { fetchIncidents, flowTileUrl, hasIncidentTiles, incidentTileUrl, isTrafficConfigured, providerName, type TrafficConfig, type TrafficIncident, TrafficError } from '../services/traffic';

export interface TrafficStatus {
  lastSuccess: number | null;
  lastAttempt: number | null;
  lastError: string | null;
  incidents: TrafficIncident[];
  incidentsFetchedAt: number | null;
}

interface Props {
  position: { lat: number; lon: number; accuracy: number } | null;
  heading: number | null;
  route: [number, number][][];
  /** Estimated stretches driven while the app was in the background (drawn dashed). */
  gapLines?: [number, number][][];
  follow: boolean;
  /** 'heading': the map turns so the driving direction points up (while following). */
  orientation: 'north' | 'heading';
  onBearing?: (deg: number) => void;
  onFollowChange: (f: boolean) => void;
  mapStyle: MapStyleId;
  theme: ResolvedTheme;
  maptilerKey: string;
  traffic: TrafficConfig & { enabled: boolean; incidents: boolean; refreshS: number; online: boolean };
  onTrafficStatus?: (s: TrafficStatus) => void;
  onMapError?: (msg: string | null) => void;
  recenterSignal?: number;
}

const ROUTE_SRC = 'hct-route';
const GAP_SRC = 'hct-route-gap';
const ink = (t: ResolvedTheme) => (t === 'light' ? '#111113' : '#f4f4f5');
const ACC_SRC = 'hct-accuracy';
/** HERE has no incident tiles: incidents from the list are drawn as dots. */
const INC_PTS = 'traffic-incident-pts';

function circlePolygon(lat: number, lon: number, radiusM: number, steps = 48): GeoJSON.Feature<GeoJSON.Polygon> {
  const coords: [number, number][] = [];
  const dLat = radiusM / 111320;
  const dLon = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } };
}

function incidentPoints(list: TrafficIncident[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: list.filter((i) => i.coordinates).map((i) => ({
      type: 'Feature', properties: { m: i.magnitude }, geometry: { type: 'Point', coordinates: i.coordinates as [number, number] },
    })),
  };
}

function firstSymbolLayer(map: MLMap): string | undefined {
  return map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
}

export function LiveMap(props: Props) {
  const { position, heading, route, gapLines, follow, orientation, onBearing, onFollowChange, mapStyle, theme, maptilerKey, traffic, onTrafficStatus, onMapError, recenterSignal } = props;
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const markerEl = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(follow);
  const [styleReady, setStyleReady] = useState(0);
  const styleRef = useRef({ id: mapStyle, theme, key: maptilerKey });
  styleRef.current = { id: mapStyle, theme, key: maptilerKey };
  // True while the plain no-internet map is showing instead of the street map.
  const offlineMapRef = useRef(false);
  const OFFLINE_MSG = 'No internet: street map hidden. Your position and route still show.';
  const statusRef = useRef<TrafficStatus>({ lastSuccess: null, lastAttempt: null, lastError: null, incidents: [], incidentsFetchedAt: null });
  const bustRef = useRef(Date.now());
  followRef.current = follow;
  const orientRef = useRef(orientation);
  orientRef.current = orientation;

  const emit = () => onTrafficStatus?.({ ...statusRef.current });

  // ---- Init map once ----
  useEffect(() => {
    if (!host.current) return;
    let map: MLMap;
    try {
      map = new maplibregl.Map({
        container: host.current,
        style: styleUrl(mapStyle, maptilerKey, theme),
        center: position ? [position.lon, position.lat] : [0, 20],
        zoom: position ? 15 : 1.5,
        attributionControl: { compact: true },
        pitchWithRotate: false,
        dragRotate: false,
        fadeDuration: 0,
      });
    } catch (e) {
      onMapError?.(`Map could not start: ${(e as Error).message}. WebGL may be unavailable.`);
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.on('style.load', () => { brightenDarkMap(map, styleRef.current.id, styleRef.current.theme); setStyleReady((n) => n + 1); });
    map.on('dragstart', () => { if (followRef.current) onFollowChange(false); });
    map.on('rotate', () => onBearing?.(map.getBearing()));
    map.on('error', (e: maplibregl.ErrorEvent & { sourceId?: string }) => {
      const sid = e.sourceId;
      if (sid === 'tt-flow' || sid === 'tt-incidents') {
        const status = (e.error as Error & { status?: number })?.status;
        statusRef.current.lastError = status === 403 || status === 401
          ? 'Traffic API key rejected (invalid, wrong domain or product not enabled).'
          : status === 429 ? 'Traffic API rate limit reached.' : 'Traffic tiles failed to load.';
        emit();
      } else if (!sid) {
        if (!offlineMapRef.current && !map.isStyleLoaded()) {
          // The street map couldn't load (no signal): switch to a plain map so the route still draws.
          offlineMapRef.current = true;
          map.setStyle(offlineStyle(styleRef.current.theme));
          onMapError?.(OFFLINE_MSG);
        } else if (!offlineMapRef.current) {
          onMapError?.('Map style failed to load. Check your connection.');
        }
      }
    });
    map.on('sourcedata', (e) => {
      if ((e.sourceId === 'tt-flow') && e.isSourceLoaded && e.tile) {
        statusRef.current.lastSuccess = Date.now();
        statusRef.current.lastError = null;
        emit();
      }
    });
    map.on('load', () => { if (!offlineMapRef.current) onMapError?.(null); });
    // Back online: bring the street map back.
    const onOnline = () => {
      if (!offlineMapRef.current) return;
      offlineMapRef.current = false;
      map.once('style.load', () => onMapError?.(null));
      map.setStyle(styleUrl(styleRef.current.id, styleRef.current.key, styleRef.current.theme));
    };
    window.addEventListener('online', onOnline);

    const el = document.createElement('div');
    el.className = 'veh-marker';
    el.innerHTML = '<div class="puck"></div>';
    markerEl.current = el;
    markerRef.current = new maplibregl.Marker({ element: el, rotationAlignment: 'map' });

    return () => { window.removeEventListener('online', onOnline); map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Style changes ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (offlineMapRef.current) {
      // Keep the plain map while offline; just match its colour to the theme.
      if (!navigator.onLine) { map.setStyle(offlineStyle(theme)); return; }
      offlineMapRef.current = false;
      onMapError?.(null);
    }
    map.setStyle(styleUrl(mapStyle, maptilerKey, theme));
  }, [mapStyle, maptilerKey, theme]);

  // ---- Recolour our layers when the theme changes ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    for (const [id, prop] of [['hct-acc-fill', 'fill-color'], ['hct-acc-line', 'line-color'], ['hct-route-glow', 'line-color'], ['hct-route', 'line-color'], ['hct-route-gap', 'line-color']] as const) {
      if (map.getLayer(id)) map.setPaintProperty(id, prop, ink(theme));
    }
    if (map.getLayer('hct-route-casing')) map.setPaintProperty('hct-route-casing', 'line-color', theme === 'light' ? '#ffffff' : '#000000');
  }, [theme, styleReady]);

  // ---- (Re)install our layers whenever a style finished loading ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    const before = firstSymbolLayer(map);
    if (!map.getSource(ACC_SRC)) {
      map.addSource(ACC_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'hct-acc-fill', type: 'fill', source: ACC_SRC, paint: { 'fill-color': ink(theme), 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'hct-acc-line', type: 'line', source: ACC_SRC, paint: { 'line-color': ink(theme), 'line-opacity': 0.35, 'line-width': 1 } });
    }
    if (!map.getSource(ROUTE_SRC)) {
      map.addSource(ROUTE_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      // Dark outline under the route so it stands out on the brighter dark map.
      if (BETTER_DARK_MODE) map.addLayer({ id: 'hct-route-casing', type: 'line', source: ROUTE_SRC, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': theme === 'light' ? '#ffffff' : '#000000', 'line-width': 8, 'line-opacity': 0.75 } });
      map.addLayer({ id: 'hct-route-glow', type: 'line', source: ROUTE_SRC, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ink(theme), 'line-width': 10, 'line-opacity': 0.25, 'line-blur': 4 } });
      map.addLayer({ id: 'hct-route', type: 'line', source: ROUTE_SRC, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ink(theme), 'line-width': 4 } });
    }
    if (!map.getSource(GAP_SRC)) {
      map.addSource(GAP_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'hct-route-gap', type: 'line', source: GAP_SRC, paint: { 'line-color': ink(theme), 'line-width': 3, 'line-opacity': 0.7, 'line-dasharray': [1.5, 1.5] } });
    }
    installTraffic(map, before);
    updateRoute();
    updateAccuracy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleReady]);

  // ---- Traffic layers ----
  const trafficActive = traffic.enabled && isTrafficConfigured(traffic) && traffic.online;
  function installTraffic(map: MLMap, before?: string) {
    const cfg: TrafficConfig = { provider: traffic.provider, key: traffic.key, proxyUrl: traffic.proxyUrl, version: traffic.version };
    for (const id of [INC_PTS, 'tt-incidents', 'tt-flow']) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
    if (!trafficActive) return;
    statusRef.current.lastAttempt = Date.now();
    map.addSource('tt-flow', { type: 'raster', tiles: [flowTileUrl(cfg, bustRef.current)], tileSize: 256, maxzoom: 22, attribution: `Traffic © ${providerName(cfg)}` });
    map.addLayer({ id: 'tt-flow', type: 'raster', source: 'tt-flow', paint: { 'raster-opacity': 0.9 } }, map.getLayer('hct-acc-fill') ? 'hct-acc-fill' : before);
    if (traffic.incidents && !hasIncidentTiles(cfg)) {
      map.addSource(INC_PTS, { type: 'geojson', data: incidentPoints(statusRef.current.incidents) });
      map.addLayer({
        id: INC_PTS, type: 'circle', source: INC_PTS,
        paint: {
          'circle-radius': 6, 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff',
          'circle-color': ['match', ['get', 'm'], 3, '#b91c1c', 2, '#f59e0b', '#64748b'],
        },
      });
    } else if (traffic.incidents) {
      map.addSource('tt-incidents', { type: 'raster', tiles: [incidentTileUrl(cfg, bustRef.current)], tileSize: 256, maxzoom: 22 });
      map.addLayer({ id: 'tt-incidents', type: 'raster', source: 'tt-incidents' }, map.getLayer('hct-acc-fill') ? 'hct-acc-fill' : before);
    }
  }

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    // A different provider or key: forget the old provider's status and incidents.
    statusRef.current = { lastSuccess: null, lastAttempt: null, lastError: null, incidents: [], incidentsFetchedAt: null };
    installTraffic(map, firstSymbolLayer(map));
    emit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trafficActive, traffic.incidents, traffic.provider, traffic.key, traffic.proxyUrl, traffic.version]);

  // Periodic refresh of traffic tiles and incident list.
  useEffect(() => {
    if (!trafficActive) return;
    const cfg: TrafficConfig = { provider: traffic.provider, key: traffic.key, proxyUrl: traffic.proxyUrl, version: traffic.version };
    const ctrl = new AbortController();
    const refreshIncidents = async () => {
      const map = mapRef.current;
      if (!map || !traffic.incidents || map.getZoom() < 9) return;
      const b = map.getBounds();
      // Keep the bbox within the API's 10,000 km² limit by clamping around the centre.
      const c = map.getCenter();
      const half = 0.4;
      const bbox: [number, number, number, number] = [
        Math.max(b.getWest(), c.lng - half), Math.max(b.getSouth(), c.lat - half),
        Math.min(b.getEast(), c.lng + half), Math.min(b.getNorth(), c.lat + half),
      ];
      try {
        const list = await fetchIncidents(cfg, bbox, ctrl.signal);
        statusRef.current.incidents = list;
        statusRef.current.incidentsFetchedAt = Date.now();
        (map.getSource(INC_PTS) as GeoJSONSource | undefined)?.setData(incidentPoints(list));
        emit();
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        statusRef.current.lastError = e instanceof TrafficError ? e.message : 'Could not load traffic incidents.';
        emit();
      }
    };
    const refresh = () => {
      const map = mapRef.current;
      if (!map) return;
      bustRef.current = Date.now();
      statusRef.current.lastAttempt = Date.now();
      (map.getSource('tt-flow') as RasterTileSource | undefined)?.setTiles([flowTileUrl(cfg, bustRef.current)]);
      (map.getSource('tt-incidents') as RasterTileSource | undefined)?.setTiles([incidentTileUrl(cfg, bustRef.current)]);
      void refreshIncidents();
    };
    const first = window.setTimeout(refreshIncidents, 1500);
    const id = window.setInterval(refresh, Math.max(30, traffic.refreshS) * 1000);
    return () => { window.clearInterval(id); window.clearTimeout(first); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trafficActive, traffic.refreshS, traffic.incidents, traffic.provider, traffic.key, traffic.proxyUrl, traffic.version]);

  // ---- Route ----
  function updateRoute() {
    const src = mapRef.current?.getSource(ROUTE_SRC) as GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: route.filter((seg) => seg.length > 1).map((seg) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: seg } })),
    });
    const gapSrc = mapRef.current?.getSource(GAP_SRC) as GeoJSONSource | undefined;
    gapSrc?.setData({
      type: 'FeatureCollection',
      features: (gapLines ?? []).map((seg) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: seg } })),
    });
  }
  useEffect(updateRoute, [route, gapLines]);

  // ---- Accuracy circle ----
  function updateAccuracy() {
    const src = mapRef.current?.getSource(ACC_SRC) as GeoJSONSource | undefined;
    if (!src) return;
    src.setData({ type: 'FeatureCollection', features: position ? [circlePolygon(position.lat, position.lon, position.accuracy)] : [] });
  }

  /** Bearing (and a lower car position, so you see more road ahead) for the current orientation mode. */
  function cameraFor(map: MLMap): { bearing: number; offset: [number, number] } {
    if (orientRef.current === 'heading' && followRef.current) {
      const h = heading ?? map.getBearing();
      return { bearing: h, offset: [0, Math.round(map.getContainer().clientHeight * 0.18)] };
    }
    return { bearing: orientRef.current === 'north' ? 0 : map.getBearing(), offset: [0, 0] };
  }

  // ---- Marker & follow ----
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || !markerEl.current) return;
    updateAccuracy();
    if (!position) { marker.remove(); return; }
    marker.setLngLat([position.lon, position.lat]);
    if (!(marker as unknown as { _map?: MLMap })._map) marker.addTo(map);
    if (heading != null) {
      if (!markerEl.current.querySelector('.arrow')) {
        markerEl.current.innerHTML = '<svg class="arrow" viewBox="0 0 40 40"><path d="M20 3 L33 35 L20 28 L7 35 Z" stroke-width="2.5" stroke-linejoin="round"/></svg>';
      }
      marker.setRotation(heading);
    } else if (!markerEl.current.querySelector('.puck')) {
      markerEl.current.innerHTML = '<div class="puck"></div>';
      marker.setRotation(0);
    }
    if (followRef.current) {
      const z = map.getZoom() < 13 ? 16 : map.getZoom();
      map.easeTo({ center: [position.lon, position.lat], zoom: z, duration: 600, essential: true, ...cameraFor(map) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position?.lat, position?.lon, position?.accuracy, heading]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !recenterSignal || !position) return;
    map.easeTo({ center: [position.lon, position.lat], zoom: Math.max(map.getZoom(), 16), duration: 500, ...cameraFor(map) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterSignal]);

  // Switching north-up / heading-up turns the map straight away.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ duration: 500, ...cameraFor(map), ...(followRef.current && position ? { center: [position.lon, position.lat] } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orientation]);

  // Resize when container changes (layout toggle / fullscreen).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !host.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(host.current);
    return () => ro.disconnect();
  }, []);

  return <div ref={host} className="map-host" aria-label="Live map" />;
}
