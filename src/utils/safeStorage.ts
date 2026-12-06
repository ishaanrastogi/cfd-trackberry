// localStorage / sessionStorage can throw in Safari (Private Browsing on older iOS, storage disabled,
// "Block All Cookies", quota). Never let that take the app down: fall back to memory.
const mem = new Map<string, string>();

function store(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    const s = window[kind];
    const k = '__dragy_probe__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

function make(kind: 'localStorage' | 'sessionStorage') {
  let s: Storage | null | undefined;
  const get = () => (s === undefined ? (s = store(kind)) : s);
  const prefix = kind + ':';
  return {
    getItem(key: string): string | null {
      try { const st = get(); if (st) return st.getItem(key); } catch { /* fall through */ }
      return mem.get(prefix + key) ?? null;
    },
    setItem(key: string, value: string): void {
      try { const st = get(); if (st) { st.setItem(key, value); return; } } catch { /* fall through */ }
      mem.set(prefix + key, value);
    },
  };
}

export const safeLocal = make('localStorage');
export const safeSession = make('sessionStorage');
