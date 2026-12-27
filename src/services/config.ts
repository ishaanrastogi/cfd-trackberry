import type { UpdateNotice } from '../utils/whatsNew';

// Build-time configuration from environment variables (Vite exposes VITE_* only).
// These values end up in the public bundle: use only domain-restricted, browser-safe keys.

export const ENV = {
  tomtomKey: (import.meta.env.VITE_TOMTOM_API_KEY as string | undefined)?.trim() ?? '',
  hereKey: (import.meta.env.VITE_HERE_API_KEY as string | undefined)?.trim() ?? '',
  maptilerKey: (import.meta.env.VITE_MAPTILER_API_KEY as string | undefined)?.trim() ?? '',
  trafficProxyUrl: (import.meta.env.VITE_TRAFFIC_PROXY_URL as string | undefined)?.trim() ?? '',
};

export interface CrewConfig {
  firebase: { apiKey: string; authDomain: string; projectId: string; storageBucket?: string; messagingSenderId?: string; appId: string };
  /** Firebase User UID of the crew owner. The same value goes in firestore.rules. */
  ownerUid: string;
  /** Host of the local Firebase emulators (tests only). */
  emulator?: string;
}
const CREW_LIVE: CrewConfig | null = {
  firebase: {
    apiKey: 'AIzaSyA7rzwhSM5LnNUMuwzumGCUtyIUqs3KZbs',
    authDomain: 'trackberry-b5ffa.firebaseapp.com',
    projectId: 'trackberry-b5ffa',
    storageBucket: 'trackberry-b5ffa.firebasestorage.app',
    messagingSenderId: '290643802378',
    appId: '1:290643802378:web:07c3c517339bddcd25a2f3',
  },
  ownerUid: 'u4lcZ2GTGgM1eNLiEmOABZRJhNQ2',
};
/**
 * Crew accounts and leaderboard (Firebase). These settings are not secret: firestore.rules protects the data.
 * Rollback: set CREW_LIVE to null. The Leaderboard tab and accounts disappear, History goes back to its own tab,
 * and nothing saved on phones changes.
 */
export const CREW: CrewConfig | null = import.meta.env.VITE_CREW_EMULATOR
  ? { firebase: { apiKey: 'demo', authDomain: 'demo-trackberry.firebaseapp.com', projectId: 'demo-trackberry', appId: 'demo' }, ownerUid: 'owner', emulator: import.meta.env.VITE_CREW_EMULATOR as string }
  : CREW_LIVE;
/** Turn on once everyone has joined: the app then opens only for crew members. Until then accounts are optional. */
export const CREW_REQUIRED: boolean = CREW !== null && import.meta.env.VITE_CREW_REQUIRED === '1';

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
 * Security notice in the same bar. Each phone shows it for 24 hours from the first time it opens the update.
 * It goes before "What's new", which comes back afterwards if it still has days left. Rollback: set to null.
 */
export const SECURITY_NOTICE: UpdateNotice | null = {
  id: '2026-12-security',
  tag: 'Security',
  title: 'TrackBerry security update',
  short: 'We tightened security',
  days: 1,
  offerUntil: Date.parse('2027-01-31T23:59:59Z'),
  items: [
    { title: 'Your data is untouched', text: 'Trips, runs, laps, personal bests, cars and your account are all still here. You don\'t need to do anything.' },
    { title: 'Only our own code runs', text: 'The browser now blocks any script that isn\'t part of TrackBerry.' },
    { title: 'Safer backups', text: 'Backup files no longer include your API keys, and a damaged or tampered file can\'t break your settings.' },
    { title: 'Keep the crew safe', text: 'Don\'t post the passcode or invite codes in public, and use a password for your account that you don\'t use anywhere else.' },
  ],
};

/**
 * "What's new" bar at the top of the app. Each phone shows it for `days` days from the first time it opens the
 * update, or until it is closed. For the next update, change the text and the id. Rollback: set to null.
 */
export const UPDATE_NOTICE: UpdateNotice | null = {
  id: '2026-12-share-card',
  title: "What's new in TrackBerry",
  short: 'Redesigned share card',
  days: 7,
  offerUntil: Date.parse('2027-01-31T23:59:59Z'),
  items: [
    { title: 'New share card', text: 'Every test run has a new card with the TrackBerry logo, your car, a speed curve and peak acceleration. Open a run in History to share it or save it as a picture.' },
    { title: 'Honest slope', text: 'If your phone didn\'t record the height properly, slope now says "Not measured" instead of 0%. Runs you already saved are corrected too.' },
    { title: 'Which car are you driving?', text: 'With two or more cars saved, the app asks before every test and track session. Personal bests are kept for each car.' },
    { title: 'Older runs', text: 'If you have more than one car, open Share my PBs or History › Bests and say which car they were in.' },
    { title: 'Profile picture', text: 'Add one in Settings › Account & crew. The crew sees it next to your times.' },
    { title: 'Leaderboard', text: 'Open it, enter your invite code and add your car, then choose which PBs to share. Only times from closed tracks and drag strips.' },
    { title: 'History has moved', text: 'It is now at the top of Settings. Everything you saved is still there, along with run reports and personal bests.' },
  ],
};
