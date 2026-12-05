export function uid(prefix = ''): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c) return prefix + c.randomUUID();
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
