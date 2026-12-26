import { useCallback, useState } from 'react';
import { SECURITY_NOTICE, UPDATE_NOTICE } from '../services/config';
import { useNow } from '../hooks/misc';
import { useTripRecorder } from '../hooks/tripRecorder';
import { closeNotice, noticeActive, type UpdateNotice as NoticeText } from '../utils/whatsNew';
import { IconX } from './Icons';
import { Modal } from './ui';

const NOTICES = [SECURITY_NOTICE, UPDATE_NOTICE].filter((n): n is NoticeText => n !== null);

/** Security notice, then the "What's new" bar. Each goes away by itself, or when closed. Hidden while a trip is recording. */
export function UpdateNotice() {
  const rec = useTripRecorder();
  const now = useNow(60_000);
  const [, setClosed] = useState(0);
  const [open, setOpen] = useState(false);
  const hide = useCallback(() => setOpen(false), []);
  if (rec.state === 'recording' || rec.state === 'paused') return null;
  const notice = NOTICES.find((n) => noticeActive(n, now));
  if (!notice) return null;

  const dismiss = () => { closeNotice(notice); setOpen(false); setClosed((c) => c + 1); };
  return (
    <>
      <div className="update-notice" role="status">
        <button className="update-notice-open" onClick={() => setOpen(true)}>
          <span className="update-notice-tag">{notice.tag ?? 'New'}</span>
          <span className="update-notice-text">{notice.short}</span>
          <span className="update-notice-more">See</span>
        </button>
        <button className="update-notice-x" onClick={dismiss} aria-label="Close update notice"><IconX width={16} height={16} /></button>
      </div>
      {open && (
        <Modal title={notice.title} onClose={hide}>
          <ul className="update-notice-list">
            {notice.items.map((i) => <li key={i.title}><b>{i.title}</b><span>{i.text}</span></li>)}
          </ul>
          <button className="btn btn-primary btn-block" style={{ marginTop: 16 }} onClick={dismiss}>Got it</button>
        </Modal>
      )}
    </>
  );
}
