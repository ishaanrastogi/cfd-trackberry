export const APP_NAME = 'CFD TRACKBERRY';
export const APP_TAGLINE = 'Know Your Car. Measure Its Performance.';
const LOGO_SRC = `${import.meta.env.BASE_URL}logo.webp`;

/** CFD CREW badge (silver ring, black-and-white car). */
export function LogoMark({ size = 32 }: { size?: number }) {
  return <img className="brand-logo" src={LOGO_SRC} width={size} height={size} style={{ width: size, height: size }} alt="CFD CREW logo" decoding="async" />;
}

export function Wordmark() {
  return (
    <div style={{ minWidth: 0 }}>
      <div className="brand-name">CFD <span>TRACKBERRY</span></div>
    </div>
  );
}
