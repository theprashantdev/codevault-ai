import { describe, expect, it, vi } from 'vitest';
import {
  LEGACY_LOCAL_STORAGE_KEYS,
  purgeLegacyLocalStorage,
} from '../../src/core/privacyMigration';

describe('purgeLegacyLocalStorage', () => {
  it('removes both legacy keys without calling getItem and leaves unrelated keys intact', () => {
    const store = new Map<string, string>([
      ['cv_key_v2', 'sk-or-v1-synthetic-legacy-placeholder'],
      ['cv_hist_v2', JSON.stringify([{ lang: 'JS', preview: 'legacy' }])],
      ['unrelated_app_pref', 'keep-me'],
    ]);

    const getItemSpy = vi.fn((key: string) => store.get(key) ?? null);
    const removeItemSpy = vi.fn((key: string) => {
      store.delete(key);
    });
    const mockStorage = {
      getItem: getItemSpy,
      removeItem: removeItemSpy,
    };

    const attempted = purgeLegacyLocalStorage(mockStorage);

    expect(attempted).toBe(LEGACY_LOCAL_STORAGE_KEYS.length);
    expect(removeItemSpy).toHaveBeenCalledTimes(2);
    expect(removeItemSpy).toHaveBeenCalledWith('cv_key_v2');
    expect(removeItemSpy).toHaveBeenCalledWith('cv_hist_v2');
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(store.has('cv_key_v2')).toBe(false);
    expect(store.has('cv_hist_v2')).toBe(false);
    expect(store.get('unrelated_app_pref')).toBe('keep-me');
  });

  it('handles null or throwing storage gracefully', () => {
    expect(purgeLegacyLocalStorage(null)).toBe(0);

    const throwingStorage = {
      removeItem: vi.fn(() => {
        throw new Error('SecurityError: storage blocked');
      }),
    };
    expect(() => purgeLegacyLocalStorage(throwingStorage)).not.toThrow();
    expect(purgeLegacyLocalStorage(throwingStorage)).toBe(0);
  });
});
