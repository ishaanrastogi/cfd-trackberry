// Shared by the build (encrypts the app) and the lock screen (decrypts it), so the two can't drift apart.
// File layout: 12-byte random IV, then the AES-256-GCM ciphertext (which includes its own integrity tag).

/**
 * Fixed on purpose: a phone remembers the derived key, and it has to keep working after each app update.
 * Changing this (or the passcode) signs every phone out.
 */
const SALT = 'cfd-trackberry/app-lock/v1';
/** OWASP's recommended minimum for PBKDF2-SHA256. Slows down guessing; about a second on an older phone. */
const ITERATIONS = 600_000;
const IV_BYTES = 12;

/** The encrypted app is public, so guesses can't be rate limited. Length is what keeps it safe. */
export const MIN_PASSCODE_LENGTH = 12;

/** Same result however the phone's keyboard composes accents or adds a trailing space. */
export function normalizePasscode(passcode: string): string {
  return passcode.normalize('NFC').trim();
}

export async function deriveKey(passcode: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(normalizePasscode(passcode)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false, // not extractable: scripts can use the saved key but not read it out
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(IV_BYTES + body.length);
  out.set(iv);
  out.set(body, IV_BYTES);
  return out;
}

/** Rejects when the key is wrong or the file was changed. */
export async function decrypt(key: CryptoKey, file: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = file.subarray(0, IV_BYTES);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, file.subarray(IV_BYTES)));
}
