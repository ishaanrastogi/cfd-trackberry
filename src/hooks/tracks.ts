import { useLiveQuery } from 'dexie-react-hooks';
import { getTrackSummaries } from '../database/repo';
import { groupTracks, type TrackGroup } from '../utils/trackRecords';

/** Every track with its laps, fastest first. Undefined while loading. */
export function useTracks(): TrackGroup[] | undefined {
  return useLiveQuery(async () => groupTracks(await getTrackSummaries()), []);
}
