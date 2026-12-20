import { Buffer } from 'buffer';
import type { AndroidAccess } from '../../vendor/shared/conversation/computerReferences';

export type { AndroidAccess };
export const ACCESS_QUERY = ': remoteai-android-access-v1';
const basicActions = new Map([
  ['remoteai device-info', 'info'],
  ['remoteai open-settings', 'settings'],
  ['remoteai open-wifi', 'wifi'],
  ['remoteai open-developer-options', 'developer'],
] as const);

export type DeviceAction = 'info' | 'settings' | 'wifi' | 'developer' | 'shell';
export interface DeviceRequest {
  command: string;
  cwd: string | null;
  timeoutSeconds: number;
}
export interface DeviceApproval extends DeviceRequest {
  id: string;
  mode: AndroidAccess;
  action: DeviceAction;
}
export interface DeviceResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export function successfulResult(stdout: string, durationMs = 0): DeviceResult {
  return { stdout, stderr: '', exitCode: 0, timedOut: false, truncated: false, durationMs: Math.max(0, durationMs) };
}

export function parseMessage(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== 'string' || raw.length > 64 * 1024) return;
  try {
    const message: unknown = JSON.parse(raw);
    if (message && typeof message === 'object' && !Array.isArray(message)) return message as Record<string, unknown>;
  } catch {
    // Ignore unrelated or malformed frames without logging command data.
  }
}

export function parseRequest(value: unknown): DeviceRequest | undefined {
  if (!value || typeof value !== 'object') return;
  const { command, cwd, timeoutSeconds = 30, shell = 'auto' } = value as Record<string, unknown>;
  if (shell !== 'auto' && shell !== 'sh') return;
  if (typeof command !== 'string' || !command.trim() || !safeText(command, 16 * 1024)) return;
  if (cwd != null && (typeof cwd !== 'string' || !cwd.startsWith('/') || !safeText(cwd, 4096))) return;
  if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds)
    || timeoutSeconds < 1 || timeoutSeconds > 60) return;
  return { command, cwd: cwd ?? null, timeoutSeconds };
}

// Do not allow terminal controls or bidi overrides to disguise the command on the approval screen.
function safeText(text: string, limit: number) {
  return Buffer.byteLength(text, 'utf8') <= limit && !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text);
}

export function deviceAction(request: DeviceRequest): DeviceAction {
  for (const [command, action] of basicActions) {
    if (!request.cwd && request.command === command) return action;
  }
  return 'shell';
}

export function parsePort(value: string, optional = false) {
  if (!value && optional) return 0;
  const port = Number(value);
  return /^\d{1,5}$/.test(value) && port > 0 && port <= 65535 ? port : null;
}
