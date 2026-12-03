import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, doc, onSnapshot, writeBatch } from 'firebase/firestore';
import { firebase } from './firebase';
import type { AppData } from './types';
import { emptyData, parseData } from './utils/storage';
import { COLLECTIONS, diff, type CollectionName, type Write } from './utils/sync';

export interface SyncStatus {
  /** Changes saved on this device that the server has not confirmed. */
  pending: boolean;
  /** Showing the device cache because the server has not answered. */
  fromCache: boolean;
}

/** Drops a malformed document so one bad record cannot break the whole app. */
function valid(name: CollectionName, row: unknown): boolean {
  try {
    parseData({ ...emptyData(), [name]: [row] });
    return true;
  } catch {
    return false;
  }
}

export function useCloudData(uid: string) {
  const [data, setData] = useState<AppData>(emptyData);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<SyncStatus>({ pending: false, fromCache: true });
  const latest = useRef(data);

  useEffect(() => {
    const { db } = firebase!;
    const loaded = new Set<string>();
    const meta: Record<string, SyncStatus> = {};
    const apply = (key: string, patch: Partial<AppData>, m: { hasPendingWrites: boolean; fromCache: boolean }) => {
      latest.current = { ...latest.current, ...patch };
      setData(latest.current);
      loaded.add(key);
      meta[key] = { pending: m.hasPendingWrites, fromCache: m.fromCache };
      const all = Object.values(meta);
      setStatus({ pending: all.some((x) => x.pending), fromCache: all.some((x) => x.fromCache) });
      if (loaded.size === COLLECTIONS.length + 1) setReady(true);
    };
    const fail = (e: Error) => setError(`Cloud sync failed: ${e.message}`);
    const options = { includeMetadataChanges: true };

    const stops = COLLECTIONS.map((name) =>
      onSnapshot(
        collection(db, 'users', uid, name),
        options,
        (snap) => {
          // Reuse unchanged objects so diff() only sees real edits.
          const known = new Map<string, any>(latest.current[name].map((e) => [e.id, e]));
          const touched = new Set(snap.docChanges().map((c) => c.doc.id));
          const rows = snap.docs.flatMap((d) => {
            const old = known.get(d.id);
            if (old && !touched.has(d.id)) return [old];
            const row = { ...d.data(), id: d.id };
            return valid(name, row) ? [row] : [];
          });
          apply(name, { [name]: rows } as Partial<AppData>, snap.metadata);
        },
        fail,
      ),
    );
    stops.push(
      onSnapshot(
        doc(db, 'users', uid, 'meta', 'settings'),
        options,
        (snap) => {
          const { settings } = parseData({ ...emptyData(), settings: snap.data() });
          apply('settings', { settings }, snap.metadata);
        },
        fail,
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [uid]);

  const change = useCallback(
    (fn: (d: AppData) => AppData) => {
      const { db } = firebase!;
      const prev = latest.current;
      const next = fn(prev);
      const writes: Write[] = diff(prev, next);
      latest.current = next;
      setData(next);
      // A batch holds at most 500 writes. Commits are not awaited: offline they resolve only on reconnect.
      for (let i = 0; i < writes.length; i += 400) {
        const batch = writeBatch(db);
        for (const w of writes.slice(i, i + 400)) {
          if (w.type === 'settings') batch.set(doc(db, 'users', uid, 'meta', 'settings'), w.value, { merge: true });
          else if (w.type === 'set') batch.set(doc(db, 'users', uid, w.collection, w.id), w.value);
          else batch.delete(doc(db, 'users', uid, w.collection, w.id));
        }
        batch.commit().catch((e: Error) => setError(`A change was not saved to the cloud: ${e.message}`));
      }
    },
    [uid],
  );

  return { data, change, ready, status, error };
}
