// Build-time configuration from environment variables (Vite exposes VITE_* only).
// These values end up in the public bundle: use only domain-restricted, browser-safe keys.

export const ENV = {
  tomtomKey: (import.meta.env.VITE_TOMTOM_API_KEY as string | undefined)?.trim() ?? '',
  maptilerKey: (import.meta.env.VITE_MAPTILER_API_KEY as string | undefined)?.trim() ?? '',
  trafficProxyUrl: (import.meta.env.VITE_TRAFFIC_PROXY_URL as string | undefined)?.trim() ?? '',
};

export const APP_NAME = "CFD TRACKBERRY";
export const APP_SHORT = 'TRACKBERRY';
export const APP_TAGLINE = 'Know Your Car. Measure Its Performance.';
export const APP_VERSION = '1.0.0';
