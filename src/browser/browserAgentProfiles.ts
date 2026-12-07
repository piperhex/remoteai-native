export interface BrowserAgentProfile { id: string; name: string; mobile: string; desktop: string }
interface Preference { selected: string; profiles: BrowserAgentProfile[] }
interface Storage { getItemSync(key: string): string | null; setItemSync(key: string, value: string): void }

const defaultPreference: Preference = { selected: 'system', profiles: [] };
const profileId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validHeader = (value: unknown) =>
  typeof value === 'string' && value.trim() === value && /^[ -~]{1,1024}$/.test(value);

function validProfiles(value: unknown): value is BrowserAgentProfile[] {
  if (!Array.isArray(value) || value.length > 50) return false;
  const ids = new Set<string>();
  return value.every(p => {
    if (!p || typeof p.id !== 'string' || p.id.length !== 36 || !profileId.test(p.id) || ids.has(p.id)
      || typeof p.name !== 'string' || !p.name.trim() || [...p.name].length > 80
      || !validHeader(p.mobile) || !validHeader(p.desktop)) return false;
    ids.add(p.id);
    return true;
  });
}

function resolveSelection(id: unknown, profiles: BrowserAgentProfile[]): string {
  return typeof id === 'string' && (id === 'chrome' || profiles.some(p => p.id === id)) ? id : 'system';
}

export class BrowserAgentProfiles {
  private readonly key: string;
  private readonly listeners = new Set<() => void>();
  private pending?: Promise<void>;
  private state = { ...defaultPreference, offline: false, saveError: false };

  constructor(private baseUrl: string, private storage: Storage) {
    this.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    this.key = 'remoteai.browser.agents.v1:' + this.baseUrl;
    try {
      const cache = JSON.parse(storage.getItemSync(this.key) ?? 'null');
      if (cache && (cache.version === undefined || cache.version === 1) && validProfiles(cache.profiles)) {
        // Older caches also recorded Chrome when nobody had made a choice.
        const selected = cache.version === undefined && cache.selected === 'chrome' ? 'system' : cache.selected;
        this.state = { ...this.state, selected: resolveSelection(selected, cache.profiles),
          profiles: cache.profiles };
      }
    } catch { /* An unreadable cache leaves the native WebView in control. */ }
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(next: typeof this.state) {
    this.state = next;
    this.listeners.forEach(listener => listener());
  }

  private save(selected: string, profiles: BrowserAgentProfile[], offline: boolean) {
    try {
      this.storage.setItemSync(this.key, JSON.stringify({ version: 1, selected, profiles }));
      this.publish({ selected, profiles, saveError: false, offline });
    } catch { this.publish({ ...this.state, saveError: true, offline }); }
  }

  select = (id: string) => {
    if (resolveSelection(id, this.state.profiles) === id) this.save(id, this.state.profiles, this.state.offline);
  };

  refresh = () => {
    this.pending ??= this.fetchProfiles().finally(() => { this.pending = undefined; });
    return this.pending;
  };

  private async fetchProfiles() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(this.baseUrl + '/browser-agents', { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) throw new Error();
      const { profiles } = await response.json();
      if (!validProfiles(profiles)) throw new Error();
      this.save(resolveSelection(this.state.selected, profiles), profiles, false);
    } catch { this.publish({ ...this.state, offline: true }); }
    finally { clearTimeout(timer); }
  }
}
