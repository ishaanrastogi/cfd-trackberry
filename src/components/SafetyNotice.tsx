import { Banner } from './ui';

export const SAFETY_TEXT = 'Never operate your phone while driving. Configure and mount the device securely before driving or have a passenger operate it.';
export const TRACK_TEXT = 'Performance testing is only permitted on closed, legal test tracks. Do not speed or drive dangerously on public roads.';
export const GPS_DISCLAIMER = "Phone GPS measurements are not certified timing-gear measurements and may differ materially from dedicated high-frequency GNSS devices. Results are for personal reference only.";

export function SafetyNotice({ track = false }: { track?: boolean }) {
  return (
    <Banner kind="danger">
      <strong>Safety: </strong>{SAFETY_TEXT}{track && <> <strong>{TRACK_TEXT}</strong></>}
    </Banner>
  );
}
