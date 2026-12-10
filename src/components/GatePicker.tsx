import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type * as GeoJSON from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../services/maplibreSetup';
import { useSettings } from '../hooks/settings';
import { styleUrl, brightenDarkMap } from '../services/mapStyles';
import { gateFromEdges } from '../utils/laps';
import { gateEnds } from './RouteMap';
import { Segmented } from './ui';
import { IconLocate, IconX } from './Icons';
import type { MapStyleId, TrackGate, TrackLayout } from '../types';

type Pt = { lat: number; lon: number };
type Mode = 'circuit' | 'sprint';
type Target = 'start' | 'finish';

const SRC = 'picker-lines';

/**
 * Full-screen map for placing the start/finish line(s) by tapping both edges of the track.
 * Circuit: one shared start/finish line. Sprint: separate start and finish lines.
 */
export function GatePicker({ initial, here, onSave, onClose }: {
  initial: TrackLayout | null;
  here: Pt | null;
  onSave: (layout: TrackLayout) => void;
  onClose: () => void;
}) {
  const { settings, maptilerKey, resolvedTheme } = useSettings();
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [mode, setMode] = useState<Mode>(initial?.finish ? 'sprint' : 'circuit');
  const [start, setStart] = useState<TrackGate | null>(initial?.start ?? null);
  const [finish, setFinish] = useState<TrackGate | null>(initial?.finish ?? null);
  const [target, setTarget] = useState<Target>('start');
  const [pending, setPending] = useState<Pt | null>(null);
  const [style, setStyle] = useState<MapStyleId>(maptilerKey ? 'satellite' : settings.mapStyle === 'satellite' ? 'auto' : settings.mapStyle);
  const styleRef = useRef({ id: style, theme: resolvedTheme });
  styleRef.current = { id: style, theme: resolvedTheme };
  const [ready, setReady] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  // Keep the latest values for map event handlers.
  const st = useRef({ pending, target, mode, start, finish });
  st.current = { pending, target, mode, start, finish };

  useEffect(() => {
    if (!host.current) return;
    const center = initial?.start ?? here;
    let map: MLMap;
    try {
      map = new maplibregl.Map({
        container: host.current,
        style: styleUrl(style, maptilerKey, resolvedTheme),
        center: center ? [center.lon, center.lat] : [0, 20],
        zoom: center ? 17 : 1.5,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch (e) {
      setErr(`Map could not start: ${(e as Error).message}`);
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.on('style.load', () => { brightenDarkMap(map, styleRef.current.id, styleRef.current.theme); setReady((n) => n + 1); });
    map.on('error', (e: maplibregl.ErrorEvent & { sourceId?: string }) => { if (!e.sourceId) setErr('Map could not load. Check your connection.'); });
    map.on('click', (e) => {
      const p = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      const s = st.current;
      if (!s.pending) { setPending(p); return; }
      const g = gateFromEdges(s.pending, p);
      setPending(null);
      if (s.target === 'start') {
        setStart(g);
        if (s.mode === 'sprint' && !s.finish) setTarget('finish');
      } else {
        setFinish(g);
      }
    });
    if (here) {
      const el = document.createElement('div');
      el.className = 'veh-marker';
      el.innerHTML = '<div class="puck"></div>';
      new maplibregl.Marker({ element: el }).setLngLat([here.lon, here.lat]).addTo(map);
    }
    // Browser toolbars on phones grow/shrink the viewport: keep the map canvas matched to its box.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.resize()) : null;
    ro?.observe(host.current);
    document.documentElement.classList.add('picker-open');
    return () => { ro?.disconnect(); document.documentElement.classList.remove('picker-open'); map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const firstStyle = useRef(true);
  useEffect(() => {
    if (firstStyle.current) { firstStyle.current = false; return; }
    mapRef.current?.setStyle(styleUrl(style, maptilerKey, resolvedTheme));
  }, [style, maptilerKey, resolvedTheme]);

  // Draw lines and the pending first tap.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const features: GeoJSON.Feature[] = [];
    const line = (g: TrackGate, kind: string) => features.push({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: gateEnds(g) } });
    if (start) line(start, 'start');
    if (mode === 'sprint' && finish) line(finish, 'finish');
    if (pending) features.push({ type: 'Feature', properties: { kind: 'pending' }, geometry: { type: 'Point', coordinates: [pending.lon, pending.lat] } });
    const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
    const src = map.getSource(SRC) as GeoJSONSource | undefined;
    if (src) { src.setData(data); return; }
    map.addSource(SRC, { type: 'geojson', data });
    map.addLayer({ id: 'pk-casing', type: 'line', source: SRC, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#000', 'line-width': 10 } });
    map.addLayer({ id: 'pk-line', type: 'line', source: SRC, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': ['match', ['get', 'kind'], 'finish', '#f87171', '#ffffff'], 'line-width': 6, 'line-dasharray': [1, 1] } });
    map.addLayer({ id: 'pk-pt', type: 'circle', source: SRC, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': '#fff', 'circle-stroke-color': '#000', 'circle-stroke-width': 3 } });
  }, [ready, start, finish, pending, mode]);

  const complete = !!start && (mode === 'circuit' || !!finish);
  const hint = pending
    ? 'Now tap the other edge of the track.'
    : target === 'start'
      ? (mode === 'circuit' ? 'Tap one edge of the track where the start/finish line is.' : 'Start line: tap one edge of the track.')
      : 'Finish line: tap one edge of the track.';
  const redraw = (t: Target) => { setTarget(t); setPending(null); if (t === 'start') setStart(null); else setFinish(null); };

  return createPortal(
    <div className="picker" role="dialog" aria-modal="true" aria-label="Place start and finish lines">
      <div className="picker-stage">
        <div ref={host} className="picker-map" />
        <div className="picker-top">
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX /></button>
          <div className="picker-hint">{err ?? hint}</div>
          {here && <button className="icon-btn" onClick={() => mapRef.current?.easeTo({ center: [here.lon, here.lat], zoom: 17 })} aria-label="Go to my position"><IconLocate /></button>}
        </div>
      </div>
      <div className="picker-panel">
        <Segmented<Mode> ariaLabel="Line type" value={mode} onChange={(m) => { setMode(m); setPending(null); setTarget(m === 'sprint' && start && !finish ? 'finish' : 'start'); }}
          options={[{ value: 'circuit', label: 'Circuit (one line)' }, { value: 'sprint', label: 'Sprint (start + finish)' }]} />
        <div className="row wrap" style={{ gap: 6 }}>
          <button className={`chip chip-select ${target === 'start' ? 'on' : ''}`} onClick={() => redraw('start')}>{start ? '↺ Redraw ' : '● '}{mode === 'circuit' ? 'start/finish' : 'start'}</button>
          {mode === 'sprint' && <button className={`chip chip-select ${target === 'finish' ? 'on' : ''}`} onClick={() => redraw('finish')}>{finish ? '↺ Redraw ' : '● '}finish</button>}
          <span className="grow" />
          <Segmented<MapStyleId> ariaLabel="Map style" value={style} onChange={setStyle}
            options={[{ value: 'auto', label: 'Map' }, { value: 'standard', label: 'Street' }, { value: 'satellite', label: 'Satellite', disabled: !maptilerKey }]} />
        </div>
        <div className="picker-actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!complete} onClick={() => start && onSave({ start, finish: mode === 'sprint' ? finish : null, savedAt: Date.now() })}>
            {complete ? 'Use these lines' : mode === 'sprint' && start ? 'Draw the finish line' : 'Draw the line'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
