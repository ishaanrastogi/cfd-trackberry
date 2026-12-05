import { setWorkerUrl } from 'maplibre-gl';
// MapLibre v6 ships its web worker as a separate ES module. Bundlers cannot follow its
// runtime `new URL(..., import.meta.url)`, so we let Vite emit the worker file and point MapLibre at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);
