/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  readonly VITE_TOMTOM_API_KEY?: string;
  readonly VITE_HERE_API_KEY?: string;
  readonly VITE_MAPTILER_API_KEY?: string;
  readonly VITE_TRAFFIC_PROXY_URL?: string;
  readonly VITE_BASE_PATH?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
