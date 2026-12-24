import { useCallback, useState } from 'react';
import { UPDATE_NOTICE } from '../services/config';
import { useNow } from '../hooks/misc';
import { useTripRecorder } from '../hooks/tripRecorder';
import { closeNotice, noticeActive } from '../utils/whatsNew';
import { IconX } from './Icons';
import { Modal } from './ui';

/** "What's new" bar. Goes away by itself after a week, or when closed. Hidden while a trip is recording. */
export function UpdateNotice() {
  return UPDATE_NOTICE ? <Notice notice={UPDATE_NOTICE} /> : null;
}

function Notice({ notice }: { notice: NonNullable<typeof UPDATE_NOTICE> }) {
  const rec = useTripRecorder();
  const now = useNow(60_000);
  const [closed, setClosed] = useState(false);
  const [open, setOpen] = useState(false);
  const hide = useCallback(() => setOpen(false), []);
  if (closed || rec.state === 'recording' || rec.state === 'paused' || !noticeActive(notice, now)) return null;

  const dismiss = () => { closeNotice(notice); setClosed(true); };
  return (
    <>
      <div className="update-notice" role="status">
        <button className="update-notice-open" onClick={() => setOpen(true)}>
          <span className="update-notice-tag">New</span>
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
