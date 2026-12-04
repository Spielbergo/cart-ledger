import type { AppData, Settings } from '../types';

export const COLLECTIONS = ['shifts', 'mileage', 'expenses', 'offdays'] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

export type Write =
  | { type: 'set'; collection: CollectionName; id: string; value: object }
  | { type: 'delete'; collection: CollectionName; id: string }
  | { type: 'settings'; value: Partial<Settings> };

/**
 * Turns a change to the app data into the smallest set of document writes, so two devices
 * editing different entries never overwrite each other. Unchanged entries keep their object reference.
 */
export function diff(prev: AppData, next: AppData): Write[] {
  const writes: Write[] = [];
  for (const collection of COLLECTIONS) {
    const before = new Map<string, object>(prev[collection].map((e) => [e.id, e]));
    for (const entry of next[collection]) {
      if (before.get(entry.id) !== entry) writes.push({ type: 'set', collection, id: entry.id, value: entry });
      before.delete(entry.id);
    }
    for (const id of before.keys()) writes.push({ type: 'delete', collection, id });
  }
  const changed = (Object.keys(next.settings) as (keyof Settings)[]).filter((k) => next.settings[k] !== prev.settings[k]);
  if (changed.length) writes.push({ type: 'settings', value: Object.fromEntries(changed.map((k) => [k, next.settings[k]])) });
  return writes;
}
