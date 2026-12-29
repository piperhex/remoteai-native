import canonicalCopy from '@remoteai/i18n/copy/client/permissionWait';
import { desktopFailure } from './diagnostics';
import { DESKTOP_OPERATION, type DesktopPermissionStatus, type DesktopSystemPermission } from './protocol';
import { getGuiToolWatch } from '../remote-chat/toolUpdates';

const WAITING: Record<DesktopSystemPermission, string> = canonicalCopy;

export function desktopPermission(message: string): DesktopSystemPermission | undefined {
  const code = desktopFailure(message).desktopError;
  if (code === 'screen-permission') return 'screenRecording';
  if (code === 'accessibility-permission') return 'accessibility';
}

export function waitingForDesktopPermission(message: string) {
  return Object.values(WAITING).includes(message);
}

interface Options {
  permission: DesktopSystemPermission;
  check: () => Promise<DesktopPermissionStatus>;
  status: (message: string) => void;
  ready: () => void;
  unavailable: string;
}

/** Wait on a host permission subscription without reopening capture. */
export class DesktopPermissionWait {
  private stopped = false;
  private available = false;
  private generation = 0;
  private unsubscribe?: () => void;
  private message: string;

  constructor(private readonly options: Options) {
    this.message = WAITING[options.permission];
  }

  setAvailable(available: boolean) {
    if (this.stopped) { if (available) this.options.status(this.message); return; }
    if (this.available === available) return;
    this.available = available;
    const generation = ++this.generation;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (!available) return;
    this.options.status(this.message);
    // Let a synchronous close/offline signal cancel registration before transport work starts.
    queueMicrotask(() => {
      if (generation !== this.generation) return;
      const receive = (result: DesktopPermissionStatus) => {
        if (generation !== this.generation) return;
        if (!result || ![null, 'screenRecording', 'accessibility'].includes(result.required)) {
          this.finish(this.options.unavailable); return;
        }
        if (result.required !== this.options.permission) { this.stop(); this.options.ready(); }
      };
      const fallback = () => {
        if (generation !== this.generation) return;
        void this.options.check().then(receive).catch(error => {
          if (generation !== this.generation) return;
          const message = error instanceof Error ? error.message : String(error);
          if (['不支持的远程桌面操作。', '桌面连接信息无效，请重新连接。'].includes(message)) {
            this.finish(this.options.unavailable);
          } else if (desktopFailure(error).desktopError === 'desktop-disabled') this.finish(message);
        });
      };
      const watch = getGuiToolWatch(this.options.check);
      if (!watch) { fallback(); return; }
      const stop = watch({ operation: DESKTOP_OPERATION, action: 'permissions' }, receive, fallback);
      if (generation !== this.generation) stop();
      else this.unsubscribe = stop;
    });
  }

  private finish(message: string) { this.stop(); this.message = message; this.options.status(message); }

  stop() { this.stopped = true; this.generation++; this.unsubscribe?.(); this.unsubscribe = undefined; }
}
