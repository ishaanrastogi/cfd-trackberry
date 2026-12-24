// Remembers the unlocked key on this phone, so the passcode isn't needed before every drive or offline.
// Its own small database, separate from the trips database. Storage problems just mean typing the passcode again.
const DB = 'trackberry-lock';
const STORE = 'keys';
const ID = 'app';

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function loadKey(): Promise<CryptoKey | null> {
  try { return (await run<CryptoKey | undefined>('readonly', (s) => s.get(ID))) ?? null; } catch { return null; }
}

export async function saveKey(key: CryptoKey): Promise<void> {
  try { await run('readwrite', (s) => s.put(key, ID)); } catch { /* private browsing: ask again next time */ }
}

export async function forgetKey(): Promise<void> {
  try { await run('readwrite', (s) => s.delete(ID)); } catch { /* nothing saved */ }
}
