import { useEffect, useRef, useState } from 'react';
import { renderLongImage, type LongImageSpec } from '../services/longImage';
import { savePng, sharePng } from '../services/share';
import { IconDownload, IconShare } from './Icons';
import { toast } from './ui';

/**
 * "Share as a long picture" card. The image is rendered as soon as the page opens, so tapping Share
 * opens the share sheet straight away (iOS rejects navigator.share after slow async work).
 * `renderKey` changes when the content changes; `build` is only called then.
 */
export function ShareLong({ build, renderKey, filename, text, contents }: { build: () => LongImageSpec; renderKey: string; filename: string; text: string; contents: string }) {
  const blob = useRef<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    blob.current = null;
    setUrl(null); setErr(null);
    const t = window.setTimeout(async () => {
      try {
        const b = await renderLongImage(buildRef.current());
        if (cancelled) return;
        blob.current = b;
        made = URL.createObjectURL(b);
        setUrl(made);
      } catch (e) {
        if (!cancelled) setErr((e as Error).message);
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); if (made) URL.revokeObjectURL(made); };
  }, [renderKey]);

  const share = async () => {
    const b = blob.current;
    if (!b) { toast('Image is still being made, try again in a moment'); return; }
    const res = await sharePng(b, filename, 'CFD TRACKBERRY', text);
    if (res === 'downloaded') toast('Sharing is not supported here, so the image was downloaded');
  };
  const save = () => { if (blob.current) { savePng(blob.current, filename); toast('Image saved'); } };

  return (
    <div className="card share-long">
      <div className="row-between">
        <div className="card-title" style={{ margin: 0 }}>Share as a picture</div>
        {url && <button className="btn btn-sm btn-ghost" onClick={() => setOpen((o) => !o)}>{open ? 'Hide preview' : 'Preview'}</button>}
      </div>
      <p className="tiny dim" style={{ margin: '6px 0 10px' }}>One tall image with {contents}. Send it on WhatsApp, Instagram or anywhere.</p>
      {open && url && <div className="share-long-preview"><img src={url} alt="Share image preview" /></div>}
      {err && <div className="tiny" style={{ color: 'var(--danger, #ef4444)' }}>Could not make the image: {err}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn btn-primary grow" disabled={!url} onClick={share}><IconShare /> {url ? 'Share' : 'Preparing…'}</button>
        <button className="btn grow" disabled={!url} onClick={save}><IconDownload /> Save image</button>
      </div>
    </div>
  );
}
