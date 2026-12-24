// First code to run on the site. The real app (src/main.tsx) is published only as an encrypted file;
// this asks for the passcode, decrypts the app in memory and starts it.
import '../polyfills';
import './lock.css';
import { gunzipSync, strFromU8 } from 'fflate';
import { payloadUrl, startUnlocked } from 'virtual:locked-app';
import { decrypt, deriveKey } from './crypto';
import { forgetKey, loadKey, saveKey } from './keyStore';
import { countTry, lockoutLeft, resetTries } from './tries';

const root = document.getElementById('root')!;

async function fetchPayload(): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(payloadUrl);
  if (!res.ok) throw new Error(`App file: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

function start(plain: Uint8Array) {
  stopWatchingForUpdates();
  const app = JSON.parse(strFromU8(gunzipSync(plain))) as { js: string; css: string };
  const style = document.createElement('style');
  style.textContent = app.css;
  document.head.append(style);
  // Inline rather than a blob: URL, so import.meta.url stays the page address (MapLibre builds URLs from it).
  const script = document.createElement('script');
  script.type = 'module';
  script.textContent = app.js;
  document.body.append(script);
}

// While locked, the app's own updater isn't running. If a newer version arrives (for example after the
// passcode was changed), reload into it, or the new passcode would be tried against the old saved copy.
const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
const reload = () => window.location.reload();
function watchForUpdates() {
  if (!sw?.controller) return;
  sw.addEventListener('controllerchange', reload);
  void sw.getRegistration().then((r) => r?.update()).catch(() => undefined);
}
function stopWatchingForUpdates() { sw?.removeEventListener('controllerchange', reload); }

function showLock() {
  watchForUpdates();
  root.innerHTML = `
    <main class="lock">
      <img src="${import.meta.env.BASE_URL}trackberry-logo.webp" alt="CFD TRACKBERRY" width="960" height="287">
      <form>
        <label class="lock-title" for="lock-passcode">Enter the crew passcode</label>
        <input id="lock-passcode" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required aria-describedby="lock-error">
        <button type="button" id="lock-keys" class="lock-keys">Use number keypad</button>
        <label class="lock-remember"><input id="lock-remember" type="checkbox" checked> Stay unlocked on this phone</label>
        <button type="submit">Unlock</button>
        <p id="lock-error" class="lock-error" role="alert"></p>
      </form>
    </main>`;
  const form = root.querySelector('form')!;
  const input = root.querySelector<HTMLInputElement>('#lock-passcode')!;
  const remember = root.querySelector<HTMLInputElement>('#lock-remember')!;
  const button = root.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const error = root.querySelector('#lock-error')!;

  // The full keyboard comes first on purpose: the page shouldn't hint at what the passcode looks like.
  const keys = root.querySelector<HTMLButtonElement>('#lock-keys')!;
  keys.addEventListener('click', () => {
    const numeric = input.inputMode !== 'numeric';
    input.inputMode = numeric ? 'numeric' : 'text';
    keys.textContent = numeric ? 'Use full keyboard' : 'Use number keypad';
    input.blur(); // phones only swap keyboards when the box is focused again
    input.focus();
  });

  /** While too many wrong tries are on record, blocks the form and counts down. */
  function showLockout(): boolean {
    const left = lockoutLeft();
    if (!left) return false;
    const minutes = Math.ceil(left / 60_000);
    input.value = '';
    input.disabled = button.disabled = true;
    error.textContent = `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    window.setTimeout(() => {
      if (showLockout()) return;
      input.disabled = button.disabled = false;
      error.textContent = '';
    }, Math.min(left, 15_000));
    return true;
  }
  showLockout();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (button.disabled || showLockout()) return;
    button.disabled = true;
    button.textContent = 'Unlocking…';
    error.textContent = '';
    void unlock(input.value, remember.checked).then((message) => {
      if (!message) return;
      button.textContent = 'Unlock';
      if (showLockout()) return;
      error.textContent = message;
      button.disabled = false;
      input.select();
    });
  });
}

/** Starts the app, or returns what to tell the person. */
async function unlock(passcode: string, remember: boolean): Promise<string | null> {
  let file: Uint8Array<ArrayBuffer>;
  try { file = await fetchPayload(); } catch { return "Couldn't load the app. Check your internet and try again."; }
  let key: CryptoKey;
  try { key = await deriveKey(passcode); } catch { return "This browser can't unlock the app. Open the https link in an up-to-date Safari or Chrome."; }
  const left = countTry();
  let plain: Uint8Array;
  try { plain = await decrypt(key, file); } catch { return `Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left.`; }
  resetTries();
  if (remember) await saveKey(key);
  start(plain);
  return null;
}

async function boot() {
  if (startUnlocked) { await startUnlocked(); return; } // `npm run dev` only
  const saved = await loadKey();
  if (saved) {
    let file: Uint8Array<ArrayBuffer> | null = null;
    try { file = await fetchPayload(); } catch { /* no connection and not saved offline: the lock screen explains */ }
    if (file) {
      let plain: Uint8Array | null = null;
      try { plain = await decrypt(saved, file); } catch { await forgetKey(); } // the passcode was changed
      if (plain) { start(plain); return; }
    }
  }
  showLock();
}

void boot();
