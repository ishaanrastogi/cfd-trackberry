import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { crewMessage, removePhoto, savePhoto } from '../services/crew';
import { PHOTO_PX, cropSquare, drawCrop, encodePhoto, openPicture, type Crop } from '../utils/photo';
import { Avatar, usePhoto } from './Avatar';
import { Modal, toast } from './ui';

/** Your own picture: choose, change or remove it. */
export function PhotoEditor({ uid, username }: { uid: string; username: string }) {
  const has = !!usePhoto(uid);
  const file = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // so the same picture can be chosen again
    if (!f) return;
    try { setImg(await openPicture(f)); } catch { toast("That picture can't be opened. Try a JPG or PNG."); }
  };
  const close = () => { if (img) URL.revokeObjectURL(img.src); setImg(null); };
  const save = (jpeg: string) => {
    savePhoto(uid, jpeg).catch((e) => toast(crewMessage(e)));
    toast(navigator.onLine ? 'Picture saved' : "Picture will be sent when you're back online");
    close();
  };
  return (
    <div className="card row photo-card">
      <Avatar uid={uid} name={username} size={72} />
      <div className="grow">
        <b>Profile picture</b>
        <div className="tiny dim">Optional. Only the crew sees it.</div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn btn-sm" onClick={() => file.current?.click()}>{has ? 'Change' : 'Add picture'}</button>
          {has && <button className="btn btn-sm btn-ghost" onClick={() => { removePhoto(uid).catch((e) => toast(crewMessage(e))); toast('Picture removed'); }}>Remove</button>}
        </div>
      </div>
      <input ref={file} type="file" accept="image/*" hidden aria-label="Choose a picture" onChange={(e) => void pick(e)} />
      {img && <CropModal img={img} onClose={close} onSave={save} />}
    </div>
  );
}

function CropModal({ img, onClose, onSave }: { img: HTMLImageElement; onClose: () => void; onSave: (jpeg: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, cx: 0.5, cy: 0.5 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { if (canvas.current) drawCrop(canvas.current, img, crop); }, [img, crop]);
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const from = drag.current;
    if (!from) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    drag.current = { x: e.clientX, y: e.clientY };
    const shown = e.currentTarget.clientWidth;
    setCrop((c) => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const s = cropSquare(w, h, c);
      const k = s.size / shown;
      // From the clamped square, so dragging past an edge doesn't build up slack.
      return { ...c, cx: (s.x + s.size / 2 - dx * k) / w, cy: (s.y + s.size / 2 - dy * k) / h };
    });
  };
  const save = () => { try { onSave(encodePhoto(img, crop)); } catch { toast("That picture can't be used. Try another one."); } };
  return (
    <Modal title="Move and zoom" onClose={onClose}>
      <div className="col" style={{ gap: 14 }}>
        <canvas ref={canvas} className="photo-crop" width={PHOTO_PX * 2} height={PHOTO_PX * 2} aria-label="Your picture. Drag to move it."
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY }; }}
          onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
        <input type="range" min={1} max={4} step={0.01} value={crop.zoom} aria-label="Zoom" onChange={(e) => setCrop({ ...crop, zoom: Number(e.target.value) })} />
        <button className="btn btn-primary btn-block" onClick={save}>Save picture</button>
      </div>
    </Modal>
  );
}
