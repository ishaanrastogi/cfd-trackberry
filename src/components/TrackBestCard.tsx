import { useState } from 'react';
import { renameTrack } from '../database/repo';
import { BestList, lapRows } from './DriveReport';
import { Modal, toast } from './ui';
import { fmtTrackLength, trackLabel, type TrackGroup } from '../utils/trackRecords';

/** Best laps on one track, with its name (tap to change). */
export function TrackBestCard({ track, currentSession, car }: { track: TrackGroup; currentSession?: string; car?: string | null }) {
  const [name, setName] = useState<string | null>(null);
  const sprint = !!track.finish;
  const save = async () => {
    await renameTrack(track.sessionIds, name ?? '');
    setName(null);
    toast('Track name saved');
  };
  return (
    <div className="card">
      {car && <div className="small muted">{car}</div>}
      <div className="row-between">
        <div className="card-title" style={{ margin: 0 }}>{trackLabel(track)}{track.lenM != null && ` · ${fmtTrackLength(track.lenM)}`}</div>
        <button className="btn btn-sm btn-ghost" onClick={() => setName(track.name)}>{track.name ? 'Rename' : 'Name track'}</button>
      </div>
      <BestList rows={lapRows(track.laps, sprint, currentSession)} />
      {name != null && (
        <Modal title="Track name" onClose={() => setName(null)}>
          <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <input className="input" aria-label="Track name" placeholder="e.g. Home circuit" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <button className="btn btn-primary btn-block" type="submit">Save</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
