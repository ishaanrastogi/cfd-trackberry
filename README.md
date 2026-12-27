# CFD TRACKBERRY

**Know Your Car. Measure Its Performance.**

Live at **https://ishaanrastogi.github.io/cfd-trackberry/**

CFD TRACKBERRY (built for the CFD CREW, Crazy Fast Driver's Crew) is a mobile-first, installable Progressive Web App that turns your phone into a GPS performance meter and live drive dashboard. It has a live speedometer, a map with live traffic, trip recording, drag-strip style acceleration tests, a lap timer for track days, a G-force meter and **Nova**, a voice co-pilot. Everything runs in the browser and deploys free to GitHub Pages. Joining the crew leaderboard needs an account; nothing else does.

> ⚠️ **Safety:** Never operate your phone while driving. Configure and mount the device securely before driving or have a passenger operate it. Performance testing is only permitted on closed, legal test tracks. Do not speed or drive dangerously on public roads.

---

## 1. Project overview

**Design.** The look follows the CFD CREW badge: brushed silver, black and white. There are **Light**, **Dark** and **System** themes (Settings › Appearance). The map switches between dark and light styles with the theme when the map style is *Auto*. Colour is used only for status (good / caution / bad), so warnings stand out.

**Navigation.** Portrait uses a bottom tab bar: Live, Track, Tests, Leaderboard, Settings. History opens from the top of Settings. Landscape hides the header and moves the tabs to a slim side rail, so the map, gauges and lap timer get the full height.


| Area | What it does |
| --- | --- |
| **LIVE** | Real GPS speed (`watchPosition`, high accuracy), smooth animated digital speedometer, max / avg speed, distance, duration, heading, accuracy and signal quality. Interactive MapLibre map with a rotating vehicle marker, the route line, recenter, full screen, Nova mute and a map style picker. Extra GPS, smoothing and traffic details sit in a collapsible section so the screen stays clean. |
| **Trips** | START TRIP → Pause / Resume → END TRIP. The summary shows **distance (km), time taken, average speed and max speed**, then you can save or discard the trip. Saved trips have a route map, speed vs time and speed vs distance charts, and CSV/JSON export. Interrupted recordings are auto-saved every 20 s and can be recovered. |
| **Live traffic** | TomTom (default) or HERE Traffic Flow + Incidents overlay (green / orange / red / dark red), incident list, last-refresh time, a freshness indicator (LIVE / STALE / unavailable) and auto refresh. If no key is configured, the app says so clearly and the map still works. |
| **Performance tests** | 0–60, 0–100, 0–160, 60–100, 80–120, 100–200 km/h, 1/8 mile, 1/4 mile, plus custom speed or distance tests. Automatic launch detection or manual start/stop. Each run gets a report: speed, height and acceleration in one chart, distance, slope and split times (every 10 km/h), with the gap to your PB. Slope reads "Not measured" when the phone sent no height or kept repeating the same one. The five best runs of every test are listed. Shows elapsed time, trap speed, peak speed, acceleration, GPS accuracy, sample interval and a data-quality grade. |
| **Track** (own tab) | Lap timer. Set the start/finish line at your GPS position. It shows the current lap, last lap, best lap and delta, plus the G-meter. Nova calls out lap times. Every lap gets the same kind of report, and each track keeps its own PB and best laps (tracks are recognised by their lines and lap length, and can be named). |
| **G-force meter** | A friction-circle G-meter with peak accel / brake / left / right. It can use **GPS-derived** g (no mounting needed) or the phone's **motion sensor** (calibrate it in the mount). |
| **Nova voice co-pilot** | Spoken alerts as you cross **50, 60, 80, 120, 140, 160, 180, 200, 220, 250 and 300 km/h** (editable). Nova also speaks on GPS loss and recovery, trip start / pause / end summaries, run Armed / Go / result / personal best, and lap times. Her personality is flirty, warm and energetic, but above 100 km/h every line is a safety warning. |
| **History & analytics** | Trips and runs filtered by date and test type. **Bests** lists the personal best and top five for every test and track. Shows personal bests, averages, best acceleration, trends, run comparison overlays (speed vs time and speed vs distance), and CSV/JSON export. |
| **Leaderboard** (own tab) | Ranked times for each built-in test and each track the crew owner has approved, with car, build and gap to first. Invite-only accounts. People choose which PBs to share, and only from closed venues. |
| **Share cards** | Branded CFD CREW PNG result cards with time, trap speed, peak speed, average acceleration, distance, date and a personal-best badge. Uses native share where supported, otherwise saves to the device. |
| **Data** | IndexedDB via Dexie with versioned migrations, JSON backup and restore (merge or replace), CSV export and delete-all. |
| **PWA** | Manifest, icons, service worker, offline app shell, install prompt, offline indicator and update prompt. |


## 2. Technology stack

React 19 · TypeScript · Vite 8 · plain modern CSS (custom design system) · React Router (HashRouter for GitHub Pages) · MapLibre GL JS 6 · Chart.js 4 + react-chartjs-2 · Dexie 4 (IndexedDB) · vite-plugin-pwa (Workbox) · html-to-image · Web Speech API (Nova) · Geolocation, DeviceMotion, Screen Wake Lock, Web Share and Vibration APIs · Vitest + fake-indexeddb.

```
src/
  components/   UI building blocks (Speedometer, LiveMap, RouteMap, GMeter, Charts, ResultCard, NovaCopilot…)
  pages/        Live, Track, Tests, History, Trip/Run detail, Compare, Settings
  hooks/        GPS provider, trip recorder, settings, G-force, misc
  services/     traffic (TomTom), map styles, Nova voice, alerts, share/export, wake lock, MapLibre setup
  utils/        geo maths, GPS processor, filters, performance engine, laps, g-force, units, CSV
  database/     Dexie schema + migrations, repositories, backup/restore
  styles/       design system
  types/        domain types
public/         favicon + PWA icons
tests/          unit tests with controlled GPS fixtures
.github/workflows/deploy.yml
```

## 3. Local installation

You need Node.js 20.19+ or 22.12+ (Node 22 LTS recommended) and npm.

```bash
npm install
```

## 4. Development server

```bash
npm run dev
```

Open the URL Vite prints, for example `http://localhost:5173/`. Browsers only allow geolocation on **https** or **localhost**. To test on your phone over Wi-Fi you need HTTPS: deploy to GitHub Pages, or use a tunnel such as `cloudflared tunnel --url http://localhost:5173`.

Other scripts:

```bash
npm test          # unit tests (GPS processing, speed/distance/acceleration, run detection, laps, Nova)
npm run typecheck # TypeScript only
npm run preview   # serve the production build locally
npm run icons     # regenerate PNG/ICO icons from the SVG sources (needs Chrome or ImageMagick)
```

## 5. Production build

```bash
npm run build
```

This type-checks the code and writes the static site to `dist/`. To build for a GitHub project site locally, use `VITE_BASE_PATH=/<repo-name>/ npm run build`.

### Crew accounts and leaderboard

Accounts, cars and shared times live in a Firebase project (`trackberry-b5ffa`, free Spark plan, Firestore in Delhi). Trips, runs, laps, maps and routes stay on the phone.

* **Settings:** `CREW_LIVE` in `src/services/config.ts`. Firebase's web settings are public by design; `firestore.rules` protects the data. Set it to `null` to switch the whole feature off (History gets its tab back).
* **Rules:** `firestore.rules` is not deployed automatically. After changing it, paste it into Firebase console › Firestore › Rules and publish.
* **Owner:** the User UID in `CREW_LIVE.ownerUid` and in `isOwner()` in the rules. The owner invites and removes people and approves tracks.
* **Making accounts compulsory:** `CREW_REQUIRED` in `src/services/config.ts` (off for now). The gate keeps "Export my data" available and never closes on a trip being recorded.
* **Profile pictures:** optional, shrunk on the phone to a 256 px JPEG and kept in Firestore (`photos/{uid}`), because Firebase's file storage needs the paid plan.
* **More than one car:** with two or more saved cars the app asks which one before every test and track session. Each run keeps its own copy of the car, and personal bests are per car (`src/utils/cars.ts`). Runs from before this have no car until the driver chooses one.
* **What can be ranked:** built-in tests and approved tracks, good or fair GPS, not steeper than 1% downhill (`src/utils/crew.ts`).
* **Tests:** `npm run test:rules` tries the rules against the Firebase emulators. Start them first with `npx firebase-tools emulators:start --project demo-trackberry` (needs Java). `VITE_CREW_EMULATOR=127.0.0.1 npm run dev` runs the app against them.

### App lock

The published site is a passcode screen plus one encrypted file (`assets/app-*.bin`, AES-256-GCM, key from the passcode with PBKDF2). The app's code and any `VITE_*` keys are inside that file, so nothing useful runs or shows without the passcode.

* **Set or change the passcode:** add or update the `APP_PASSCODE` repository secret (Settings → Secrets and variables → Actions), then run the deploy workflow again. The encrypted file is public, so guesses can't be limited: the longer the passcode, the harder it is to crack.
* **No passcode, no deploy:** the build stops if the secret is missing, and the site stays on its current version.
* **Wrong tries:** after 4 wrong passcodes the unlock screen on that device waits 30 minutes, even after a reload (`src/lock/tries.ts`). This stops guessing by hand, not someone who downloads the encrypted file and attacks it on their own computer.
* **After a change:** each phone asks for the new passcode when it next opens the app online. Trips and runs on the phone are kept. A phone that stays offline keeps its old copy.
* **Local builds:** put `APP_PASSCODE=...` in `.env.local`. `npm run dev` opens without a passcode.
* **Only our own scripts run:** the build adds a Content-Security-Policy that allows this site's files and the app's exact code (`build/lockedApp.ts`). A script from another site has to be added there first.
* **What it doesn't cover:** the source code in this repository. Anyone who can read the repository can build their own unlocked copy.

## 6. Create the GitHub repository

1. Sign in at <https://github.com> and click **New repository**.
2. Name it, for example `cfd-trackberry`. Make it **Public**, because GitHub Pages on free accounts needs a public repository. Do **not** add a README or .gitignore, because the project already has them.
3. Click **Create repository**.

## 7. Connect the local project and push to `main`

In the project folder:

```bash
git init
git add .
git commit -m "CFD TRACKBERRY"
git branch -M main
git remote add origin https://github.com/<your-username>/cfd-trackberry.git
git push -u origin main
```

## 8. Set GitHub Pages to use GitHub Actions

1. In the repository, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. (Optional) Add keys under **Settings → Secrets and variables → Actions → New repository secret** (see section 10).

## 9. GitHub Actions deployment

`.github/workflows/deploy.yml` runs on every push to `main` (and manually from the **Actions** tab). It:

1. checks out the code and installs dependencies with `npm ci`,
2. runs the unit tests,
3. runs the production build with `VITE_BASE_PATH=/<repo-name>/`,
4. adds `404.html` and `.nojekyll`, uploads `dist/` and deploys to GitHub Pages.

The workflow has the required `pages: write` and `id-token: write` permissions. If install, tests or build fail, the run fails with a red ❌ in the **Actions** tab, nothing is deployed and GitHub emails you.

**Finding your website:** after the first successful run, the URL is shown in **Settings → Pages** and on the `deploy` job in the Actions run. For a project site it looks like `https://<your-username>.github.io/<repo-name>/`. (If you name the repository `<your-username>.github.io`, set `VITE_BASE_PATH: /` in the workflow.)

## 10. Environment variables

Copy `.env.example` to `.env.local` for local development. **Never commit real keys.** `.env*` files are git-ignored.

| Variable | Purpose |
| --- | --- |
| `VITE_BASE_PATH` | Base path. The workflow sets it to `/<repo-name>/` automatically. |
| `APP_PASSCODE` | **Required for a build.** Passcode that opens the published app (see App lock, section 5). |
| `VITE_TOMTOM_API_KEY` | Optional TomTom key for live traffic. |
| `VITE_MAPTILER_API_KEY` | Optional MapTiler key that enables the Satellite / Hybrid style. |
| `VITE_TRAFFIC_PROXY_URL` | Optional proxy that adds a secret server-side (see section 12). |

You can also enter keys **inside the app** (Settings → Map, Settings → Traffic). Those keys are stored only in that browser and override the build-time values.

## 11. Map configuration

* **Dark** and **Street** styles use [OpenFreeMap](https://openfreemap.org), which has free OpenStreetMap-based vector tiles with no key. Attribution is shown on the map. OpenFreeMap limits bulk downloading, so the app does **not** prefetch or bulk-cache tiles. The service worker caches only style, sprite and font files, and tiles use the normal browser HTTP cache.
* **Satellite / Hybrid** uses MapTiler (`hybrid` style) and needs `VITE_MAPTILER_API_KEY` or a key entered in Settings. Restrict the key to your domain in the MapTiler dashboard. MapTiler's free tier has usage limits.
* The public `tile.openstreetmap.org` servers are **not** used, because their usage policy does not allow apps like this.
* To change providers, edit `src/services/mapStyles.ts`.

## 12. Traffic API configuration and API key security

1. Create a free account at [developer.tomtom.com](https://developer.tomtom.com) and create an API key with the **Traffic API** enabled. Enable **Map Display** too if you choose the Orbis (v2) API in the app.
2. **Restrict the key** to your site (for example `https://<username>.github.io`) in the key's settings.
3. Add it as the `VITE_TOMTOM_API_KEY` repository secret, or paste it in **Settings → Traffic** in the app. Then use **Test connection** in the app to check it.

The app uses Raster Flow tiles (`relative0-dark`: green = free flow, orange = moderate, red = heavy, dark red = severe), Raster Incident tiles (`s0-dark`) and the Incident Details v5 API for the list. It refreshes tiles and incidents on your interval (default 120 s) and labels data **LIVE** only when the last successful refresh is recent. Otherwise it shows **STALE** with the age, or *unavailable*. Traffic data is **never** generated by the app.

**Security notes**

* Any `VITE_*` value is embedded in the public JavaScript. Only use browser-safe keys that are **domain-restricted**.
* If a provider requires a private secret, don't put it in the frontend. Deploy a tiny proxy (for example a free Cloudflare Worker) and set `VITE_TRAFFIC_PROXY_URL`. The app then calls `<proxy>/traffic/...` with the same paths as `api.tomtom.com` and sends no key. Example Worker:

```js
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const target = new URL('https://api.tomtom.com' + url.pathname + url.search);
    target.searchParams.set('key', env.TOMTOM_KEY); // secret stays on the server
    const res = await fetch(target, { cf: { cacheTtl: 60 } });
    const out = new Response(res.body, res);
    out.headers.set('Access-Control-Allow-Origin', 'https://<username>.github.io');
    return out;
  },
};
```

## 13. Application limitations

* **Phone GPS is not a certified timing device.** Results are not certified measurements and may differ materially from dedicated 10–25 Hz GNSS devices. Most phones give about 1 fix per second through the browser. The rate is set by the device and OS and is not guaranteed.
* **Honest maths:** missing samples are never filled in. A gap longer than 2 s inside a run makes that attempt invalid. A threshold crossing is interpolated only between adjacent valid samples ≤ 1 s apart (you can configure this), and the result is marked *est.*. Otherwise the conservative sample time is used. Runs with gaps, poor accuracy or position-derived speed are flagged. The smoothed display speed is never used for results.
* **Background:** mobile browsers may pause GPS (and Nova) when the screen locks or the app is backgrounded. Recording cannot be guaranteed in the background. The app asks for a screen wake lock where supported, and you should keep it in the foreground.
* **Storage:** all data lives in this browser's IndexedDB. It is lost if you clear site data, use private browsing or switch devices without a **JSON backup**. The app requests persistent storage, but browsers may still evict data.
* **Offline:** once installed, the app interface loads offline. Live traffic and maps you haven't already viewed need internet. GPS can still work without mobile data if the phone gets satellite fixes.
* **G-meter:** GPS-derived g is approximate at 1 Hz. Sensor mode needs a fixed mount and calibration, and iOS asks for motion permission.
* **Nova:** uses the device's built-in speech voices, so the voice differs by phone. iOS only allows speech after the first tap in the app. Nova is a browser port of the Nova AI assistant's voice and personality. The original Python features (local LLM, Whisper, Kokoro TTS) can't run on a static website.
* **Vibration** is not supported on iOS Safari.
* Location history is never uploaded. Only map tile and traffic requests for the area you view go to those providers.

## Testing

* `npm test` runs 40 unit tests with **synthetic fixtures (tests only)**: unit conversion, haversine distance, GPS validation and rejection, derived speed, jitter suppression, gap handling, EMA filtering, 0–100 / 60–100 / custom / 1/8 & 1/4 mile analysis, conservative timing at 1 Hz, dropout invalidation, auto-detection, lap timing, G-force maths and Nova threshold hysteresis.
* The app was also checked end to end in headless Chrome at 390×844 (portrait), 844×390 (landscape) and 1280×800. Those checks covered every route, IndexedDB persistence across reloads, trip recording and summary, backup → delete all → restore, filtered history, GPS denied, GPS unsupported, service worker registration, the manifest and icons under a GitHub Pages sub-path.

---

CFD TRACKBERRY · Know Your Car. Measure Its Performance.
