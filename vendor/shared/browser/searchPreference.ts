import { randomUUID } from '../crypto/randomUUID';
import { DEFAULT_SEARCH_ENGINE, searchEngine, searchEngineId, validSearchTemplate,
  type CustomSearchEngine, type SearchEngine } from './searchEngine';

export type SearchStorage = { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };
export const SEARCH_ENGINE_KEY = 'remoteai:browser-search-engine';
type Settings = { engine: SearchEngine; custom: CustomSearchEngine[] };

function validEntry(entry: unknown): entry is CustomSearchEngine {
  return !!entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string'
    && entry.id.startsWith('custom-') && 'name' in entry && typeof entry.name === 'string' && !!entry.name.trim()
    && 'template' in entry && typeof entry.template === 'string' && validSearchTemplate(entry.template);
}

function readSettings(raw?: string | null): Settings {
  if (raw?.startsWith('{')) {
    try {
      const saved = JSON.parse(raw);
      const custom: CustomSearchEngine[] = Array.isArray(saved.custom) ? saved.custom.filter(validEntry) : [];
      return { engine: searchEngine(saved.selected, custom), custom };
    } catch { /* Fall back to the built-in default when saved data is malformed. */ }
  }
  return { engine: searchEngine(raw), custom: [] };
}

export class SearchPreference {
  private state = { ...readSettings(), saveError: false };
  private readonly listeners = new Set<() => void>();
  constructor(private readonly storage?: SearchStorage) { this.refresh(); }
  snapshot = () => this.state;
  subscribe = (changed: () => void) => { this.listeners.add(changed); return () => { this.listeners.delete(changed); }; };
  private notify() { this.listeners.forEach(changed => changed()); }

  refresh = () => {
    try { this.state = { ...readSettings(this.storage?.getItem(SEARCH_ENGINE_KEY)), saveError: false }; }
    catch { return; }
    this.notify();
  };

  private update(change: (settings: Settings) => Settings) {
    try {
      if (!this.storage) throw new Error('Storage unavailable');
      const next = change(readSettings(this.storage.getItem(SEARCH_ENGINE_KEY)));
      const selected = searchEngineId(next.engine);
      // Keep legacy built-in preferences readable. Save custom entries and their selection in one write.
      const value = next.custom.length ? JSON.stringify({ selected, custom: next.custom }) : selected;
      this.storage.setItem(SEARCH_ENGINE_KEY, value);
      this.state = { ...next, saveError: false };
    } catch { this.state = { ...this.state, saveError: true }; }
    this.notify();
    return !this.state.saveError;
  }

  select = (id: string) => this.update(current => ({ ...current, engine: searchEngine(id, current.custom) }));

  add = (name: string, template: string) => {
    name = name.trim(); template = template.trim();
    if (!name || !validSearchTemplate(template)) return false;
    const entry = { id: `custom-${randomUUID()}`, name, template };
    return this.update(current => ({ ...current, custom: [...current.custom, entry] }));
  };

  remove = (id: string) => this.update(current => ({
    custom: current.custom.filter(entry => entry.id !== id),
    engine: typeof current.engine !== 'string' && current.engine.id === id ? DEFAULT_SEARCH_ENGINE : current.engine,
  }));
}
