import { useState } from 'react';
import { createBackup } from '../database/backup';
import { downloadBlob } from '../utils/csv';
import { safeLocal } from '../utils/safeStorage';
import { toast } from './ui';

const NEW_URL = 'https://ishaanrastogi.github.io/cfd-trackberry/';
const OLD_BASE = '/henrys-car-telemetry/';
const KEY = 'trackberry.moveBackupSaved';

/**
 * Shown only in the Home Screen app at the old address. A Home Screen app keeps its own storage, and the
 * old address stops working after the move, so its history must travel as a backup file.
 * (In a normal browser tab the data stays automatically: same site, same storage.)
 */
export function MoveNotice() {
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const [saved, setSaved] = useState(() => safeLocal.getItem(KEY) === '1');
  const [hidden, setHidden] = useState(false);
  if (import.meta.env.BASE_URL !== OLD_BASE || !standalone || hidden) return null;

  const save = async () => {
    try {
      const b = await createBackup();
      const name = `cfd-trackberry-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const blob = new Blob([JSON.stringify(b)], { type: 'application/json' });
      const file = new File([blob], name, { type: 'application/json' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        try { await nav.share({ files: [file], title: 'CFD TRACKBERRY backup' }); } catch (e) { if ((e as Error).name !== 'AbortError') downloadBlob(blob, name); else return; }
      } else downloadBlob(blob, name);
      safeLocal.setItem(KEY, '1');
      setSaved(true);
      toast('Backup saved');
    } catch (e) { toast(`Backup failed: ${(e as Error).message}`); }
  };

  return (
    <div className="move-notice" role="status">
      <b>CFD TRACKBERRY is moving to a new address.</b>
      <span>This Home Screen app keeps its own data. Save a backup to Files now, then add <b>{NEW_URL.replace('https://', '')}</b> to your Home Screen and use Settings → Restore backup.</span>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <button className="btn btn-sm btn-primary" onClick={save}>{saved ? 'Save backup again' : 'Save backup now'}</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setHidden(true)}>Later</button>
      </div>
    </div>
  );
}
