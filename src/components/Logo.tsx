export const APP_NAME = 'CFD TRACKBERRY';
export const APP_TAGLINE = 'Know Your Car. Measure Its Performance.';
const LOGO_SRC = `${import.meta.env.BASE_URL}logo.webp`;

/** CFD CREW badge (silver ring, black-and-white car). */
export function LogoMark({ size = 32 }: { size?: number }) {
  return <img className="brand-logo" src={LOGO_SRC} width={size} height={size} style={{ width: size, height: size }} alt="CFD CREW logo" decoding="async" />;
}

/** TRACKBERRY speedometer logo. It has a soft glow, so only use it on dark backgrounds. */
export function TrackBerryLogo() {
  return <img src={`${import.meta.env.BASE_URL}trackberry-logo.webp`} width={960} height={287} alt="TRACKBERRY" decoding="async" />;
}

/** TRACKBERRY logo without the glow, for the app's own light and dark backgrounds. CSS shows the one that fits the theme. */
export function BrandLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`flat-logo ${className}`} role="img" aria-label="TRACKBERRY">
      <img className="on-dark" src={`${import.meta.env.BASE_URL}trackberry-flat-dark.webp`} width={960} height={160} alt="" decoding="async" />
      <img className="on-light" src={`${import.meta.env.BASE_URL}trackberry-flat-light.webp`} width={960} height={160} alt="" decoding="async" />
    </span>
  );
}
