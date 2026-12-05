/** Henry's Car Telemetry logo mark: a speedometer arc with a red needle inside a shield-like badge. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Henry's Car Telemetry logo">
      <defs>
        <linearGradient id="hctg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#26262b" />
          <stop offset="1" stopColor="#0a0a0b" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#hctg)" stroke="#34343a" strokeWidth="2" />
      <path d="M14 42a18 18 0 1 1 36 0" fill="none" stroke="#a9adb5" strokeWidth="4" strokeLinecap="round" />
      <path d="M40 24.3a18 18 0 0 1 10 17.7" fill="none" stroke="#e10600" strokeWidth="4" strokeLinecap="round" />
      <path d="M32 42L44 27" stroke="#ff2a1f" strokeWidth="4" strokeLinecap="round" />
      <circle cx="32" cy="42" r="4.5" fill="#f5f6f7" />
      <text x="32" y="56" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontSize="9" fill="#f5f6f7" letterSpacing="1">HCT</text>
    </svg>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div className="brand-name">Henry&apos;s Car <span>Telemetry</span></div>
      {!compact && <div className="brand-tag">Know Your Car. Measure Its Performance.</div>}
    </div>
  );
}
