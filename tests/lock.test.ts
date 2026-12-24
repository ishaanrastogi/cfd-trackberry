// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { decrypt, deriveKey, encrypt } from '../src/lock/crypto';

const data = new TextEncoder().encode('the app');

describe('app lock', () => {
  it('opens with the right passcode, ignoring spaces around it', async () => {
    const file = await encrypt(await deriveKey('three fast red cars'), data);
    expect(await decrypt(await deriveKey(' three fast red cars '), file)).toEqual(data);
  });

  it('rejects a wrong passcode and a changed file', async () => {
    const key = await deriveKey('three fast red cars');
    const file = await encrypt(key, data);
    await expect(deriveKey('Three fast red cars').then((k) => decrypt(k, file))).rejects.toThrow();
    file[file.length - 1] ^= 1;
    await expect(decrypt(key, file)).rejects.toThrow();
  });

  it('never produces the same file twice', async () => {
    const key = await deriveKey('three fast red cars');
    expect(await encrypt(key, data)).not.toEqual(await encrypt(key, data));
  });
});
