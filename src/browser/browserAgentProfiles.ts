export interface BrowserDeviceEnvironment {
  platform?: string;
  hardwareConcurrency?: number;
  touch?: boolean;
  viewport?: { width?: number; height?: number; dpr?: number };
}
export interface BrowserEnvironment {
  desktop?: BrowserDeviceEnvironment;
  mobile?: BrowserDeviceEnvironment;
  language?: string;
  timezone?: string;
  storage?: 'shared' | 'isolated' | 'temporary';
  proxy?: string;
}
export interface BrowserAgentProfile {
  id: string; name: string; mobile: string; desktop: string; environment?: BrowserEnvironment;
}
interface Storage { getItemSync(key: string): string | null; setItemSync(key: string, value: string): void }
interface Account { owner: string; read: () => Promise<Response>; current: () => boolean }

const profileId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const defaultAgent = 'chrome';

function readPreference(storage: Storage, key: string, base: string): string {
  const saved = storage.getItemSync(key);
  if (saved !== null) return saved;
  const legacy = storage.getItemSync('remoteai.browser.agents.v1:' + base);
  if (legacy === null) return defaultAgent;
  const previous = JSON.parse(legacy);
  return previous?.version === 1 && previous.selected === 'chrome' ? 'chrome' : 'system';
}

const validHeader = (value: unknown) =>
  typeof value === 'string' && value.trim() === value && /^[ -~]{1,1024}$/.test(value);

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function dimension(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 16384;
}
function validDevice(device: unknown) {
  if (device === undefined) return true;
  if (!record(device)) return false;
  const { platform, touch, hardwareConcurrency: cores, viewport } = device;
  if (platform !== undefined && !validHeader(platform)) return false;
  if (touch !== undefined && typeof touch !== 'boolean') return false;
  if (cores !== undefined && !(typeof cores === 'number' && Number.isInteger(cores) && cores >= 1 && cores <= 256)) {
    return false;
  }
  if (viewport === undefined) return true;
  if (!record(viewport)) return false;
  const { width, height, dpr } = viewport;
  return dimension(width) && dimension(height) && Boolean(width) === Boolean(height)
    && (dpr === undefined || dpr === 0 || (typeof dpr === 'number' && dpr >= 0.25 && dpr <= 8));
}
function validEnvironment(env: unknown) {
  if (env === undefined) return true;
  if (!record(env) || !validDevice(env.desktop) || !validDevice(env.mobile)) return false;
  return (env.language === undefined || validHeader(env.language))
    && (env.timezone === undefined || typeof env.timezone === 'string')
    && (env.storage === undefined || ['shared', 'isolated', 'temporary'].some(s => s === env.storage))
    && (env.proxy === undefined || typeof env.proxy === 'string');
}

function validProfiles(value: unknown): value is BrowserAgentProfile[] {
  if (!Array.isArray(value) || value.length > 50) return false;
  const ids = new Set<string>();
  return value.every(p => {
    if (!p || typeof p.id !== 'string' || !profileId.test(p.id) || ids.has(p.id)
      || typeof p.name !== 'string' || !p.name.trim() || [...p.name].length > 80
      || !validHeader(p.mobile) || !validHeader(p.desktop) || !validEnvironment(p.environment)) return false;
    ids.add(p.id);
    return true;
  });
}

export class BrowserAgentProfiles {
  private readonly key: string;
  private readonly listeners = new Set<() => void>();
  private pending?: Promise<void>;
  private preference: string = defaultAgent;
  private state = { selected: this.preference, profiles: [] as BrowserAgentProfile[], offline: false,
    saveError: false, awaitingProfile: false };

  constructor(baseUrl: string, private storage: Storage, private account?: Account) {
    const base = baseUrl.trim().replace(/\/+$/, '');
    this.key = 'remoteai.browser.profile.v2:' + JSON.stringify([base, account?.owner ?? null]);
    try {
      const selected = readPreference(storage, this.key, base);
      const managed = !!account && profileId.test(selected);
      this.preference = managed || selected === 'chrome' ? selected : 'system';
      this.state.selected = managed ? 'system' : this.preference;
      this.state.awaitingProfile = managed;
    } catch { /* Keep the initial choice if storage is unavailable. */ }
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(patch: Partial<typeof this.state>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  select = (id: string) => {
    if (id !== 'system' && id !== 'chrome' &&
      (!this.account?.current() || !this.state.profiles.some(p => p.id === id))) return;
    try {
      this.storage.setItemSync(this.key, id);
      this.preference = id;
      this.publish({ selected: id, awaitingProfile: false, saveError: false });
    } catch { this.publish({ saveError: true }); }
  };
  revoke = () => {
    this.account = undefined;
    this.preference = this.preference === 'chrome' ? 'chrome' : 'system';
    this.publish({ selected: this.preference, profiles: [], awaitingProfile: false, offline: false });
  };
  refresh = () => {
    if (!this.account) return Promise.resolve();
    this.pending ??= this.fetchProfiles(this.account).finally(() => { this.pending = undefined; });
    return this.pending;
  };
  private async fetchProfiles(account: Account) {
    try {
      const response = await account.read();
      if (this.account !== account || !account.current()) return this.revoke();
      if ([401, 403].includes(response.status)) {
        this.publish({ profiles: [], selected: this.preference === 'chrome' ? 'chrome' : 'system',
          awaitingProfile: false, offline: false });
        return;
      }
      if (!response.ok) throw new Error();
      const { profiles } = await response.json();
      if (this.account !== account || !account.current()) return this.revoke();
      if (!validProfiles(profiles)) throw new Error();
      const selected = this.preference === 'chrome' || profiles.some(p => p.id === this.preference)
        ? this.preference : 'system';
      this.publish({ profiles, selected, offline: false, awaitingProfile: false });
      if (this.preference !== selected) this.select(selected);
    } catch {
      if (this.account !== account || !account.current()) this.revoke();
      else this.publish({ offline: true });
    }
  }
}
