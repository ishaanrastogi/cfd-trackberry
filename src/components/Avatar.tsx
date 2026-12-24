import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLive } from '../hooks/crew';
import { watchPhotos } from '../services/crew';

const Photos = createContext<ReadonlyMap<string, string>>(new Map());
export const usePhoto = (uid: string) => useContext(Photos).get(uid);

/** Loads the crew's pictures once for everything inside. Members only: the server refuses anyone else. */
export function CrewPhotos({ children }: { children: ReactNode }) {
  const live = useLive('photos', watchPhotos);
  const rows = live?.rows;
  const map = useMemo(() => new Map((rows ?? []).map((p) => [p.uid, p.jpeg])), [rows]);
  return <Photos.Provider value={map}>{children}</Photos.Provider>;
}

/** Someone's picture, or their first letter. */
export function Avatar({ uid, name, size = 36 }: { uid: string; name: string; size?: number }) {
  const src = usePhoto(uid);
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {src ? <img src={src} alt="" width={size} height={size} /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}
