export const LEGACY_LOCAL_STORAGE_KEYS = ['cv_key_v2', 'cv_hist_v2'] as const;

export interface LegacyStorageCleanupTarget {
  removeItem: (key: string) => void;
}

/**
 * Deletes legacy v1 localStorage keys on startup without calling getItem,
 * logging, migrating, or transmitting their values. Leaves unrelated keys intact
 * and safely ignores unavailable or blocked browser storage.
 */
export function purgeLegacyLocalStorage(storage?: LegacyStorageCleanupTarget | null): number {
  let target: LegacyStorageCleanupTarget | null | undefined = storage;

  if (target === undefined) {
    try {
      target = typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
    } catch {
      return 0;
    }
  }

  if (!target || typeof target.removeItem !== 'function') {
    return 0;
  }

  let attempted = 0;
  for (const key of LEGACY_LOCAL_STORAGE_KEYS) {
    try {
      target.removeItem(key);
      attempted += 1;
    } catch {
      // Ignore storage errors (e.g., private browsing or blocked storage policies).
    }
  }

  return attempted;
}
