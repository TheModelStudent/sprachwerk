import { create } from 'zustand';
import { getSettings, patchSettings } from '../db/schema';
import { DEFAULT_SETTINGS, type Settings } from '../types';

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  load: () => Promise<void>;
  update: (patch: Partial<Omit<Settings, 'id'>>) => Promise<void>;
}

export const useSettings = create<SettingsState>((set) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,

  async load() {
    const settings = await getSettings();
    set({ settings, loaded: true });
  },

  async update(patch) {
    const settings = await patchSettings(patch);
    set({ settings });
  },
}));
