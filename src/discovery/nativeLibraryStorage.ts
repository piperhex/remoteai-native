import Storage from 'expo-sqlite/kv-store';
import type { PreferenceStorage } from '../../vendor/shared/library/preferences';

export const nativeLibraryStorage: PreferenceStorage = {
  getItem: key => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
  removeItem: key => Storage.removeItemSync(key),
};
