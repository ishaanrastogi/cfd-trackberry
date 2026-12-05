import type { Modification, Vehicle } from '../types';

export function vehicleTitle(v: Vehicle | null | undefined): string {
  if (!v) return 'No vehicle';
  return v.nickname || `${v.make} ${v.model}`.trim() || 'Unnamed vehicle';
}

export function vehicleSubtitle(v: Vehicle): string {
  return [v.year, v.make, v.model, v.variant].filter(Boolean).join(' ');
}

export function tyreSize(v: Vehicle): string | null {
  const t = v.tyres;
  return t.width && t.aspect && t.rim ? `${t.width}/${t.aspect} R${t.rim}` : null;
}

/** Short, factual modification summary built only from user-entered data. */
export function modSummary(v: Vehicle | null | undefined, mods: Modification[]): string {
  if (!v) return '';
  const parts: string[] = [];
  if (v.condition !== 'stock' && v.modProfile) parts.push(v.modProfile);
  const names = mods.filter((m) => m.vehicleId === v.id).map((m) => m.name || m.type);
  for (const n of names) if (!parts.includes(n)) parts.push(n);
  const ts = tyreSize(v);
  if (ts) parts.push(ts);
  if (!parts.length) return v.condition === 'stock' ? 'Stock' : '';
  const s = parts.slice(0, 6).join(' · ');
  return parts.length > 6 ? `${s} +${parts.length - 6} more` : s;
}
