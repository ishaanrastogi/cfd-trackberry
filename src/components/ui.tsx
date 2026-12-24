import { useEffect, useState, type ReactNode } from 'react';
import { useScrollLock } from '../hooks/scroll';
import { IconInfo, IconWarn, IconX, IconCheck } from './Icons';

export function Tile({ label, value, unit, sub, className }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; className?: string }) {
  return (
    <div className={`tile ${className ?? ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value num">{value}{unit && <small>{unit}</small>}</div>
      {sub != null && <div className="tile-sub">{sub}</div>}
    </div>
  );
}

export function Banner({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'danger' | 'ok'; children: ReactNode }) {
  const Icon = kind === 'ok' ? IconCheck : kind === 'info' ? IconInfo : IconWarn;
  return (<div className={`banner ${kind}`} role={kind === 'danger' ? 'alert' : 'note'}><Icon /><div>{children}</div></div>);
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useScrollLock();
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} disabled={o.disabled} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

let toastSetter: ((m: string | null) => void) | null = null;
export function toast(msg: string) { toastSetter?.(msg); }
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { toastSetter = setMsg; return () => { toastSetter = null; }; }, []);
  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => setMsg(null), 2800);
    return () => window.clearTimeout(id);
  }, [msg]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

export function ConditionChip({ condition }: { condition: 'stock' | 'modified' | 'oem_plus' }) {
  const label = condition === 'oem_plus' ? 'OEM+' : condition.toUpperCase();
  return <span className={`chip ${condition}`}>{label}</span>;
}

export function QualityChip({ grade }: { grade: 'good' | 'fair' | 'poor' | 'invalid' }) {
  const cls = grade === 'good' ? 'green' : grade === 'fair' ? 'amber' : 'orange';
  const label = grade === 'invalid' ? 'INCOMPLETE' : `${grade.toUpperCase()} DATA`;
  return <span className={`chip ${cls}`}>{label}</span>;
}
