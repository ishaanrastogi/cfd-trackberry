import type { UpdateNotice } from '../utils/whatsNew';

// Build-time configuration from environment variables (Vite exposes VITE_* only).
// These values end up in the public bundle: use only domain-restricted, browser-safe keys.

export const ENV = {
  tomtomKey: (import.meta.env.VITE_TOMTOM_API_KEY as string | undefined)?.trim() ?? '',
  hereKey: (import.meta.env.VITE_HERE_API_KEY as string | undefined)?.trim() ?? '',
  maptilerKey: (import.meta.env.VITE_MAPTILER_API_KEY as string | undefined)?.trim() ?? '',
  trafficProxyUrl: (import.meta.env.VITE_TRAFFIC_PROXY_URL as string | undefined)?.trim() ?? '',
};

export const APP_NAME = "CFD TRACKBERRY";
export const APP_SHORT = 'TRACKBERRY';
export const APP_TAGLINE = 'Know Your Car. Measure Its Performance.';
export const APP_VERSION = '1.0.0';

/**
 * Loading screen shows the TRACKBERRY wordmark "from" the CFD CREW badge.
 * Rollback: set to false (old splash: CFD CREW badge + name). Branch `rollback/before-trackberry-splash`
 * also holds the app exactly as it was before this was added.
 */
export const SHOW_TRACKBERRY_SPLASH = true;

/**
 * Advanced launch timing: exact crossing moments between GPS points, motion sensors blended through the
 * whole run, wobble-proof start detection, sensor data saved with each run, and an error range on times.
 * Rollback: set to false (previous timing), or use branch `rollback/before-advanced-timing`.
 */
export const ADVANCED_TIMING = true;

/**
 * Small "Recalibrate" button next to Arm / Start in Tests (manual sensor recalibration while parked).
 * Rollback: set to false (button disappears, nothing else changes), or use branch `rollback/before-recalibrate`.
 */
export const SHOW_RECALIBRATE = true;

/**
 * Nova voice: talk to Nova (mic button + "Hey / Hello / Hi NOVA", "Good morning NOVA" and short "Hey / Hi" wake words), voice commands for trips
 * and tests, and the three Nova characters. Rollback: set to false (Nova goes back to the race engineer
 * with spoken alerts only), or use branch `rollback/before-nova-voice`.
 */
export const NOVA_VOICE = true;

/**
 * Nova waits this long after GPS drops before saying it's lost (it often comes back within a second or two).
 * Rollback: set to 0 (speak straight away), or use branch `rollback/before-music-gps`.
 */
export const GPS_LOST_DELAY_S = 3;

/**
 * Music-friendly audio: Nova's voice is marked as a short interruption (iPhone audio session), beeps mix with
 * music instead of stopping it, and the app releases audio between sounds, so music can come back after Nova.
 * Rollback: set to false, or use branch `rollback/before-music-gps`.
 */
export const MUSIC_FRIENDLY_AUDIO = true;

/**
 * Better dark mode: map buttons that stand out on any map, lighter cards and borders, brighter small text,
 * white small buttons, a clearer dark map, and an outlined route line. Light mode is unchanged.
 * Rollback: set to false, or use branch `rollback/before-dark-mode`.
 */
export const BETTER_DARK_MODE = true;

/**
 * Background gap fill: when you leave the app during a Trip Live recording (home screen, other app, screen lock),
 * the distance driven while away is estimated from road routing (online) or the trip's own road bendiness (offline),
 * and shown as a dashed line. Rollback: set to false (the gap is joined with a straight line, as before).
 */
export const BACKGROUND_GAP_FILL = true;

/**
 * Nova chat: with a Groq API key (Settings › Nova), anything you say to Nova that isn't a command gets a short
 * conversational reply, and Nova remembers facts about you on this phone. Rollback: set to false (Nova only
 * understands commands, as before).
 */
export const NOVA_CHAT = true;

/**
 * "What's new" bar at the top of the app. Each phone shows it for `days` days from the first time it opens the
 * update, or until it is closed. For the next update, change the text and the id. Rollback: set to null.
 */
export const UPDATE_NOTICE: UpdateNotice | null = {
  id: '2026-12-run-reports',
  title: "What's new in TrackBerry",
  short: 'Run reports and personal bests',
  days: 7,
  offerUntil: Date.parse('2027-01-31T23:59:59Z'),
  items: [
    { title: 'Run reports', text: 'Every test run and every lap now gets a chart of speed, height and acceleration, plus split times.' },
    { title: 'Personal bests', text: 'TrackBerry keeps your PB and top five for every test and every track. Find them in History, under Bests.' },
    { title: 'Name your tracks', text: 'The app recognises a track you have driven before, and Nova tells you when you beat your PB.' },
    { title: 'Crew passcode', text: 'The app now opens with a passcode. Your saved trips, runs and laps are still on your phone.' },
  ],
};
