/** Common presentation contract for local and remote CLI installation. */
export interface CliRelease { version: string; size: number; ready?: boolean }
export type CliUpdatePolicy = { mode: 'automatic' } | { mode: 'paused' } | { mode: 'pinned'; version: string };
export interface CliVersionPage { versions: string[]; hasMore: boolean }

export const CLI_VERSION_MAX_LENGTH = 79;
const versionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-([\da-z.-]+))?(?:\+([\da-z.-]+))?$/i;

/** Accept only a complete release identity. The host also checks the exact tag and platform package. */
export function isCliVersion(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > CLI_VERSION_MAX_LENGTH || value !== value.trim()) return false;
  const match = versionPattern.exec(value);
  if (!match || match.slice(1, 4).some(part => /^0\d/.test(part) || !Number.isSafeInteger(Number(part)))) return false;
  if (match[4]?.split('.').some(part => !part || /^0\d+$/.test(part))) return false;
  return !match[5]?.split('.').includes('');
}

/** Tauri rejects with the host's safe message, while hosted invocations wrap it in an Error. */
export function cliPolicyError(reason: unknown): string {
  if (typeof reason === 'string') return reason;
  if (reason instanceof Error && reason.message.startsWith('client.cliVersions.')) return reason.message;
  return 'client.cliVersions.saveFailed';
}

export interface CliSnapshot {
  version: string | null;
  release: CliRelease | null;
  /** Older hosts only implement latest-version installation. */
  policy?: CliUpdatePolicy;
}
export interface CliInstallerState extends CliSnapshot {
  checking: boolean;
  installing: boolean;
  progress: { downloaded: number; total: number; phase: 'downloading' | 'installing' } | null;
  checked: boolean;
  check: () => Promise<void>;
  install: () => Promise<void>;
  onImported?: (snapshot: CliSnapshot) => Promise<void>;
  versions?: (page: number) => Promise<CliVersionPage>;
  setPolicy?: (policy: CliUpdatePolicy) => Promise<boolean>;
  savingPolicy?: boolean;
  targetVersion?: string;
  error?: string;
}
