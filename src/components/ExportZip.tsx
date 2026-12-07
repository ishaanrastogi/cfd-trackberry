import { useState } from 'react';
import { downloadBlob } from '../utils/csv';
import { IconDownload, IconShare } from './Icons';
import { toast } from './ui';

type Ready = { blob: Blob; filename: string; share: boolean };
type Mod = typeof import('../services/exportZip');

/**
 * Two-step export that works on iPhone and Android: first build the zip (can take a moment),
 * then a direct tap saves or shares it, so the browser still treats it as a user action.
 */
export function ExportZip({ label, hint, prepare, block = true }: {
  label: string; hint?: string; block?: boolean;
  prepare: (m: Mod, progress: (done: number, total: number) => void) => Promise<{ blob: Blob; filename: string; note?: string }>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const build = async () => {
    setBusy('Preparing…');
    try {
      const m = await import('../services/exportZip');
      const r = await prepare(m, (d, t) => setBusy(`Preparing ${d} of ${t}…`));
      setReady({ blob: r.blob, filename: r.filename, share: m.canShareFile(r.blob, r.filename) });
      setNote(r.note ?? null);
    } catch (e) {
      toast(`Export failed: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };
  const save = () => { if (ready) { downloadBlob(ready.blob, ready.filename); toast('Zip saved to Downloads / Files'); } };
  const share = async () => {
    if (!ready) return;
    const m = await import('../services/exportZip');
    if (!(await m.shareFile(ready.blob, ready.filename))) save();
  };
  const size = ready ? (ready.blob.size > 1048576 ? `${(ready.blob.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(ready.blob.size / 1024))} KB`) : '';

  if (!ready) {
    return (
      <div className="col" style={{ gap: 6 }}>
        <button className={`btn ${block ? 'btn-block' : 'grow'}`} disabled={!!busy} onClick={build}><IconDownload /> {busy ?? label}</button>
        {hint && !busy && <div className="tiny dim">{hint}</div>}
      </div>
    );
  }
  return (
    <div className="export-ready">
      <div className="small"><b>{ready.filename}</b> <span className="dim">· {size}</span></div>
      {note && <div className="tiny dim">{note}</div>}
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        {ready.share && <button className="btn btn-primary grow" onClick={share}><IconShare /> Share / Save to Files</button>}
        <button className={`btn grow ${ready.share ? '' : 'btn-primary'}`} onClick={save}><IconDownload /> Download zip</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setReady(null)}>Done</button>
      </div>
    </div>
  );
}
