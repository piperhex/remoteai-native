import { displaySettingsError } from './displayActions';
import { DesktopReceiver, type ReceiverOptions } from './receiver';
import type { DesktopDecoderRecovery } from './decoderRecovery';
import type { VideoCounters } from './videoCounters';
import type { DesktopSecurity, DesktopSecurityChange } from './security';
import type { DesktopCapabilities, DesktopDisplays, DesktopResolution, DesktopSettings, DesktopStats } from './protocol';

export const BACKGROUND_DISPLAY_FPS = 1;

export interface DisplaySession {
  external?: { events: ReceiverOptions; close: () => void; muted: boolean };
  receiver: DesktopReceiver;
  settings: DesktopSettings;
  displays: DesktopDisplays;
  capabilities: DesktopCapabilities;
  stream?: MediaStream;
  stats?: DesktopStats;
  status: string;
  audio: boolean;
  connected: boolean;
  failure?: string;
}

/** A viewer opens displays on demand and retains only screens it has actually visited. */
export class DesktopDisplaySession {
  private readonly sessions = new Set<DisplaySession>();
  private selected?: DisplaySession;
  private stopped = false;
  private muted = false;
  private switching = false;
  private background = false;
  private pending = Promise.resolve();
  private pendingChanges = 0;
  private closing?: Promise<void>;
  constructor(private readonly options: ReceiverOptions, private readonly privacyRestore = { failed: false },
    private readonly decoder?: DesktopDecoderRecovery) {}

  get displayId() { return this.selected?.displays.displayId; }
  get preferredSettings() { return this.selected?.settings; }
  watchSecurity(unavailable: () => void, target = this.selected) {
    if (this.stopped || !target || !this.sessions.has(target)) {
      unavailable();
      return () => {};
    }
    return target.receiver.watchSecurity(state => {
      if (!this.stopped && this.sessions.has(target)) this.receiveSecurity(state);
    }, unavailable);
  }
  async security(change: DesktopSecurityChange, target = this.selected) {
    if (this.stopped || !target || !this.sessions.has(target) || this.switching) throw new Error('请等待桌面连接后重试。');
    const state = await target.receiver.security(change);
    this.receiveSecurity(state);
    return state;
  }
  private receiveSecurity(state: DesktopSecurity) {
    for (const entry of this.sessions) {
      entry.displays.security = state;
      entry.external?.events.displays?.(entry.displays);
    }
    if (this.selected) this.options.displays?.(this.selected.displays);
  }
  get clipboard() {
    if (!this.selected) throw new Error('请等待桌面连接后重试。');
    return this.selected.receiver.clipboard;
  }
  input(input: Parameters<DesktopReceiver['input']>[0]) { this.selected?.receiver.input(input); }
  watchInputFocus(receive: (focus: import('./protocol').DesktopInputFocus | null) => void, unavailable: () => void) {
    const selected = this.selected;
    if (this.stopped || !selected) return;
    return selected.receiver.watchInputFocus(focus => {
      if (!this.stopped && this.selected === selected) receive(focus);
    }, unavailable);
  }
  async inputFocus() {
    const selected = this.selected;
    if (this.stopped || this.switching || !selected) return null;
    const focus = await selected.receiver.inputFocus();
    return !this.stopped && !this.switching && this.selected === selected ? focus : null;
  }
  frameRendered(stream: MediaStream | undefined) {
    if (stream && stream === this.selected?.stream) this.decoder?.rendered();
    this.selected?.receiver.frameRendered(stream);
  }
  mute(value: boolean) { this.muted = value; if (!this.selected?.external) this.selected?.receiver.mute(value); }

  // Visibility changes share the capture settings channel with opening and switching displays.
  private enqueue(change: () => Promise<void>) {
    this.decoder?.reset();
    this.pendingChanges++;
    const result = this.pending.then(() => { if (!this.stopped) return change(); });
    const done = () => { this.pendingChanges--; };
    this.pending = result.then(done, done); // The caller handles failure; later changes must still run.
    return result;
  }

  private captureSettings(settings: DesktopSettings, background = this.background): DesktopSettings {
    const capture = this.decoder?.capture(settings) ?? settings;
    return background ? { ...capture, fps: BACKGROUND_DISPLAY_FPS } : capture;
  }

  private sampleVideo(entry: DisplaySession, report: VideoCounters | undefined, width: number) {
    if (!this.decoder || this.selected !== entry || this.stopped || this.background || this.pendingChanges) return;
    const action = this.decoder.sample(report, width, performance.now());
    if (action === 'reconnect') return action;
    if (action !== 'limit') return;
    // Serialize with display changes. Only the wire profile is capped, never entry.settings.
    void this.enqueue(() => entry.receiver.settings(this.captureSettings(entry.settings)))
      .catch(() => { /* A lost acknowledgement must not interrupt media. First-frame timeout still applies. */ });
  }

  setBackground(background: boolean) {
    return this.enqueue(async () => {
      if (this.background === background) return;
      const entry = this.selected;
      if (entry && !entry.external && !entry.receiver.closed && entry.settings.fps !== BACKGROUND_DISPLAY_FPS) {
        await entry.receiver.settings(this.captureSettings(entry.settings, background));
      }
      this.background = background;
    });
  }

  displayWindow(id: string) {
    if (this.stopped) return;
    return [...this.sessions].find(entry => entry.displays.displayId === id && !entry.receiver.closed);
  }

  attachWindow(entry: DisplaySession, binding: NonNullable<DisplaySession['external']>) {
    entry.external = binding;
    entry.receiver.mute(binding.muted);
    return this.enqueue(async () => {
      if (entry.external === binding && (this.background || entry !== this.selected)) {
        await entry.receiver.settings(entry.settings);
      }
    });
  }

  releaseWindow(entry: DisplaySession) {
    entry.external = undefined;
    entry.receiver.mute(this.selected !== entry || this.muted);
    return this.enqueue(async () => {
      if (!this.sessions.has(entry) || entry.external || entry.receiver.closed) return;
      await entry.receiver.settings(this.captureSettings(entry.settings, this.background || this.selected !== entry));
    }).catch(error => { if (!this.stopped) this.options.status(displaySettingsError(error)); });
  }

  windowSettings(entry: DisplaySession, settings: DesktopSettings) {
    return this.enqueue(async () => {
      if (!entry.external || settings.displayId !== entry.displays.displayId) return;
      await entry.receiver.settings(settings);
      entry.settings = settings;
      if (this.selected === entry) this.options.displays?.(entry.displays);
    });
  }

  start(settings: DesktopSettings) {
    return this.enqueue(() => this.open(settings));
  }

  private async open(settings: DesktopSettings) {
    if (this.stopped) return;
    const entry = this.create(settings);
    this.select(entry);
    await entry.receiver.start(this.captureSettings(settings));
    if (this.stopped || entry.receiver.closed || this.privacyRestore.failed || !entry.displays.security?.privacyScreen
      || entry.displays.privacyScreen || entry.capabilities.control !== true || !entry.capabilities.privacyScreen) return;
    try { await entry.receiver.privacy(true); }
    catch (error) {
      // A broken privacy driver must not cause repeated locking through automatic reconnects.
      this.privacyRestore.failed = true;
      if (!this.stopped) this.options.status(typeof error === 'string' ? error
        : error instanceof Error ? error.message : 'client.remoteDesktop.privacyFailed');
    }
  }

  private create(settings: DesktopSettings): DisplaySession {
    const visible = () => !this.stopped && this.selected === entry;
    const receiver = new DesktopReceiver({ ...this.options,
      videoSample: this.decoder ? (report, width) => this.sampleVideo(entry, report, width) : undefined,
      stream: value => { entry.stream = value; entry.external?.events.stream?.(value);
        if (visible()) this.options.stream(value); },
      status: value => { entry.status = value; entry.external?.events.status?.(value);
        if (visible()) this.options.status(value); },
      stats: value => { entry.stats = value; entry.external?.events.stats?.(value);
        if (visible()) this.options.stats(value); },
      audio: value => { entry.audio = value; entry.external?.events.audio?.(value);
        if (visible()) this.options.audio?.(value); },
      capabilities: value => { entry.capabilities = value; entry.external?.events.capabilities?.(value);
        if (visible()) this.options.capabilities?.(value); },
      displays: value => {
        entry.displays = { ...entry.displays, ...value };
        entry.settings = { ...entry.settings, displayId: value.displayId };
        entry.external?.events.displays?.(value);
        if (visible()) this.options.displays?.(value);
      },
      connected: () => { entry.connected = true; if (visible()) this.options.connected?.(); },
      failed: message => {
        entry.failure = message; entry.external?.close();
        if (visible() && !this.switching) this.options.failed?.(message);
        if (!visible()) { this.sessions.delete(entry); void entry.receiver.stop(); }
      },
    });
    const entry: DisplaySession = { settings, displays: {}, capabilities: {}, status: '正在连接桌面…',
      audio: false, connected: false, receiver };
    entry.receiver.mute(true);
    this.sessions.add(entry);
    return entry;
  }

  private select(entry: DisplaySession) {
    if (!this.selected?.external) this.selected?.receiver.mute(true);
    this.selected = entry;
    entry.receiver.mute(entry.external?.muted ?? this.muted);
    this.options.stream(entry.stream);
    this.options.status(entry.status);
    this.options.audio?.(entry.audio);
    this.options.capabilities?.(entry.capabilities);
    if (entry.displays.displayId) this.options.displays?.(entry.displays);
    this.options.stats(entry.stats ?? { width: 0, height: 0, fps: 0, bitrate: 0 });
    if (entry.connected && !entry.failure && !entry.receiver.closed) this.options.connected?.();
  }

  settings(next: DesktopSettings) {
    return this.enqueue(() => this.updateSettings(next));
  }

  private async updateSettings(next: DesktopSettings) {
    const previous = this.selected;
    if (this.stopped || !previous) return;
    if (next.displayId === previous.displays.displayId) {
      await previous.receiver.settings(this.captureSettings(next)); previous.settings = next; return;
    }
    this.switching = true;
    try { await this.switchDisplay(previous, next); }
    finally {
      this.switching = false;
      if (!this.stopped && this.selected?.failure) this.options.failed?.(this.selected.failure);
    }
  }

  private async switchDisplay(previous: DisplaySession, next: DesktopSettings) {
    this.options.status('正在切换显示器…');
    if (!previous.capabilities.displaySessions) {
      previous.external?.close();
      await previous.receiver.stop(); this.sessions.delete(previous);
      if (!this.stopped) await this.open(next);
      return;
    }
    let target: DisplaySession | undefined;
    try {
      if (!previous.external) await previous.receiver.settings(this.captureSettings(previous.settings, true));
      if (this.stopped) return;
      target = [...this.sessions].find(entry =>
        entry.displays.displayId === next.displayId && !entry.failure && !entry.receiver.closed);
      if (target) {
        if (!target.external) {
          await target.receiver.settings(this.captureSettings(next)); target.settings = next;
        }
      } else {
        target = this.create(next);
        await target.receiver.start({ ...this.captureSettings(next), retainedSession: previous.receiver.sessionId });
      }
      if (this.stopped) return;
      if (target.failure || target.receiver.closed) throw new Error(target.failure ?? target.status);
      this.select(target);
    } catch (error) {
      if (target) { this.sessions.delete(target); await target.receiver.stop(); }
      if (!this.stopped) {
        if (!previous.external) await previous.receiver.settings(this.captureSettings(previous.settings));
        this.select(previous);
      }
      throw error;
    }
  }

  async privacy(enabled: boolean, target = this.selected) {
    // Physical displays can disappear during privacy setup; release their captures before changing topology.
    return this.enqueue(async () => {
      if (!target || !this.sessions.has(target)) return;
      for (const entry of this.sessions) entry.external?.close();
      if (this.selected !== target) this.select(target);
      await this.closeBackground();
      await target.receiver.privacy(enabled);
    });
  }
  async resolution(size: DesktopResolution) {
    if (!this.selected || this.stopped) throw new Error('桌面连接已结束。');
    return this.selected.receiver.resolution(size);
  }
  private async closeBackground() {
    const background = [...this.sessions].filter(entry => entry !== this.selected);
    background.forEach(entry => this.sessions.delete(entry));
    await Promise.all(background.map(entry => entry.receiver.stop()));
  }
  stop() {
    this.stopped = true;
    for (const entry of this.sessions) entry.external?.close();
    this.closing ??= Promise.all([...this.sessions].map(entry => entry.receiver.stop())).then(() => {
      this.sessions.clear(); this.selected = undefined;
    });
    return this.closing;
  }
}
