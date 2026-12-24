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

/** Provided by build/lockedApp.ts. */
declare module 'virtual:locked-app' {
  /** Address of the encrypted app. */
  export const payloadUrl: string;
  /** Opens the app without a passcode. Only in `npm run dev`; always null in a build. */
  export const startUnlocked: (() => Promise<unknown>) | null;
}
