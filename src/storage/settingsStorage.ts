import { DEFAULT_SETTINGS, type AppSettings } from '../types/assistant';

const SETTINGS_STORAGE_KEY = 'risu.settings.v1';

export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Fall back to .env values when saved localStorage strings are empty
      geminiApiKey: parsed.geminiApiKey?.trim() || DEFAULT_SETTINGS.geminiApiKey,
      fallbackApiKey:
        parsed.fallbackApiKey?.trim() || DEFAULT_SETTINGS.fallbackApiKey,
      nvidiaApiKey: parsed.nvidiaApiKey?.trim() || DEFAULT_SETTINGS.nvidiaApiKey,
      nvidiaModel: parsed.nvidiaModel?.trim() || DEFAULT_SETTINGS.nvidiaModel,
      tavilyApiKey: parsed.tavilyApiKey?.trim() || DEFAULT_SETTINGS.tavilyApiKey,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors silently
  }
}

export function resetSettings(): AppSettings {
  try {
    window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore
  }
  return { ...DEFAULT_SETTINGS };
}
