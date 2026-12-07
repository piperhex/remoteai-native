import type { PageCommand } from './session';
export function interact(view: Window, command: PageCommand & { snapshotId?: string },
  keyboard: (view: Window, key: string) => unknown, pointer: (position: unknown) => void): Record<string, unknown>;
