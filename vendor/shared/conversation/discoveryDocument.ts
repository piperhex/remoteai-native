import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { randomUUID } from '../crypto/randomUUID';
import type { LoungeResult, LoungeSource } from '../lounge/agentReference';
import type { WebhookOperation, StatusResult, WebhookSource } from '../webhooks/reference';
import { checkFileUploadSize } from '../remote-chat/policy';
import type { ConnectionMode } from '../remote-chat/protocol';

export const DISCOVERY_EVENT = 'discovery/document';
export type DocumentModule = 'notes' | 'boards' | 'workbooks' | 'mind-map' | 'presentations';
export type DiscoveryReference = {
  module: DocumentModule;
  /** Absent for a read-only preview. Never use a recent workbook's path as its ID. */
  id?: string;
  /** Random per selection. Only the originating client and the host transport need this value. */
  binding?: string;
} | { module: 'lounge'; id: string; binding: string; allowSend: boolean }
  | { module: 'webhooks'; id: string; binding: string };

const extensions = {
  notes: '.md', boards: '.excalidraw', workbooks: '.xlsx', 'mind-map': '.json', presentations: '.pptx',
};

export function isDocumentModule(page: string): page is DocumentModule {
  return Object.hasOwn(extensions, page);
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const maxReferences = 128;
export const REFERENCE_HOURS = 8;
const lifetime = REFERENCE_HOURS * 60 * 60_000;

/** Rebuild untrusted uploads with just the permitted metadata. */
export function discoveryReference(value: unknown, name: string): DiscoveryReference | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { module, id, binding } = value as Partial<DiscoveryReference>;
  if (module === 'webhooks') {
    if (!name.toLowerCase().endsWith('.json') || typeof id !== 'string' || !uuid.test(id)
      || typeof binding !== 'string' || !uuid.test(binding) || 'allowSend' in value) return;
    return { module, id, binding };
  }
  if (module === 'lounge') {
    const { allowSend } = value as { allowSend?: unknown };
    if (!name.toLowerCase().endsWith('.json') || typeof allowSend !== 'boolean'
      || typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)
      || typeof binding !== 'string' || !uuid.test(binding)) return;
    return { module, id, binding, allowSend };
  }
  if (!module || typeof module !== 'string' || !isDocumentModule(module)
    || !name.toLowerCase().endsWith(extensions[module])) return;
  if (id === undefined && binding === undefined && module === 'workbooks') return { module };
  if (typeof id !== 'string' || (!uuid.test(id) && !(module === 'mind-map' && id === 'main'))
    || typeof binding !== 'string' || !uuid.test(binding)) return;
  return { module, id, binding };
}

export interface DocumentSnapshot {
  bytes: string | Uint8Array;
  /** Commit only if the exact copy read above is still current. */
  replace(bytes: Uint8Array): Promise<SaveStatus> | SaveStatus;
}
export interface DocumentSource {
  id: string;
  read(signal: AbortSignal): Promise<DocumentSnapshot | undefined>;
}
export type SaveStatus = 'saved' | 'changed' | 'invalid' | 'unavailable';
type Reply = { status: 'read'; data: string } | { status: SaveStatus | 'tooLarge' } | LoungeResult | StatusResult;
interface Target { requestId: string; binding: string }
export type DiscoveryRequest = { operation: 'discoveryDocument' } & Target & (
  { action: 'claim' } | { action: 'finish'; result: Reply });
type DocumentOperation = { module: DocumentModule; id: string; limit: number } & (
  { action: 'read' } | { action: 'save'; revision: string; data: string });
type Operation = DocumentOperation | ({ module: 'lounge'; id: string } & Parameters<LoungeSource['perform']>[0])
  | ({ module: 'webhooks'; id: string } & WebhookOperation);
export interface DiscoveryTransport {
  request<T>(body: DiscoveryRequest): Promise<T>;
  subscribe(listener: (event: { method: string; params: object }) => void): (() => void) | Promise<() => void>;
}

type Entry = { expires: number } & ({ module: DocumentModule; source: DocumentSource; mode: ConnectionMode }
  | { module: 'lounge'; source: LoungeSource }
  | { module: 'webhooks'; source: WebhookSource & { id: string } });
const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
export const documentBytes = (value: string | Uint8Array) => typeof value === 'string' ? utf8ToBytes(value) : value;

function allowed(bytes: Uint8Array, limit: number, mode: ConnectionMode) {
  if (!Number.isSafeInteger(limit) || limit < bytes.length) return false;
  if (!bytes.length) return true;
  try { checkFileUploadSize(bytes.length, mode); return true; }
  catch { return false; }
}

async function perform(entry: Entry, operation: Operation, signal: AbortSignal): Promise<Reply> {
  if (signal.aborted || operation.module !== entry.module || operation.id !== entry.source.id) {
    return { status: 'unavailable' };
  }
  if (entry.module === 'lounge') {
    return operation.module === 'lounge' ? entry.source.perform(operation, signal) : { status: 'unavailable' };
  }
  if (entry.module === 'webhooks') {
    return operation.module === 'webhooks' ? entry.source.perform(operation, signal) : { status: 'unavailable' };
  }
  if (operation.module === 'lounge' || operation.module === 'webhooks') return { status: 'unavailable' };
  const current = await entry.source.read(signal);
  if (!current || signal.aborted) return { status: 'unavailable' };
  const bytes = documentBytes(current.bytes);
  if (!allowed(bytes, operation.limit, entry.mode)) return { status: 'tooLarge' };
  if (operation.action === 'read') return { status: 'read', data: fromByteArray(bytes) };
  if (operation.action !== 'save' || digest(bytes) !== operation.revision) return { status: 'changed' };
  const edited = toByteArray(operation.data);
  if (!allowed(edited, operation.limit, entry.mode)) return { status: 'tooLarge' };
  if (digest(edited) === operation.revision) return { status: 'saved' };
  return { status: await current.replace(edited) };
}

/** Lives with the account's reference provider, independent of the selected page or document. */
export class DiscoverySources {
  private entries = new Map<string, Entry>();
  private lifetime = new AbortController();
  private handled = new Set<string>();

  constructor(private newId: () => string = randomUUID) {}

  bind(module: DocumentModule, source: DocumentSource, mode: ConnectionMode) {
    this.prune();
    const binding = this.newId();
    this.entries.set(binding, { module, source, mode, expires: Date.now() + lifetime });
    return { module, binding, id: source.id };
  }

  bindLounge(source: LoungeSource): DiscoveryReference {
    this.prune();
    const binding = this.newId();
    this.entries.set(binding, { module: 'lounge', source, expires: Date.now() + lifetime });
    return { module: 'lounge', id: source.id, binding, allowSend: source.allowSend };
  }

  bindWebhooks(source: WebhookSource) {
    this.prune();
    const binding = this.newId();
    const id = this.newId();
    this.entries.set(binding, { module: 'webhooks', source: { ...source, id }, expires: Date.now() + lifetime });
    return { module: 'webhooks' as const, id, binding };
  }

  private prune() {
    for (const [key, entry] of this.entries) if (entry.expires <= Date.now()) this.entries.delete(key);
  }

  accepted() {
    if (this.entries.size > maxReferences) this.entries.delete(this.entries.keys().next().value!);
  }

  remove(binding: string) { this.entries.delete(binding); }

  clear() {
    this.lifetime.abort();
    this.lifetime = new AbortController();
    this.entries.clear();
    this.handled.clear();
  }

  async receive(transport: DiscoveryTransport, params: object) {
    const { requestId, challenge } = params as { requestId?: string; challenge?: string };
    if (typeof requestId !== 'string' || !uuid.test(requestId) || typeof challenge !== 'string') return;
    this.prune();
    // A broadcast carries no file, binding, document ID, operation or content. Authenticate it before replying.
    for (const [binding, entry] of this.entries) {
      if (digest(utf8ToBytes(requestId + ':' + binding)) !== challenge) continue;
      // The host broadcasts to both Agent Hub and the floating view. Claim each authenticated request once.
      if (this.handled.has(requestId)) return;
      this.handled.add(requestId);
      if (this.handled.size > 256) this.handled.delete(this.handled.values().next().value!);
      const target = { operation: 'discoveryDocument' as const, requestId, binding };
      const signal = this.lifetime.signal;
      let operation: Operation;
      try {
        operation = await transport.request<Operation>({ ...target, action: 'claim' });
      } catch (error) {
        // A reconnect may deliver the same Webhook challenge. Only a failed claim
        // can be attempted again. Keep the guard for every received command, even on lost receipts.
        if (entry.module === 'webhooks' && !signal.aborted) this.handled.delete(requestId);
        throw error;
      }
      if (signal.aborted || this.entries.get(binding) !== entry || entry.expires <= Date.now() || !operation) return;
      const result = await perform(entry, operation, signal).catch(() => ({ status: 'unavailable' as const }));
      if (!signal.aborted) await transport.request({ ...target, action: 'finish', result });
      return;
    }
  }
}
