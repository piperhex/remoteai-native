import { isPhoneId, type PhoneTarget } from '../remote-chat/devices';
import { uiText } from '../localization/uiText';
import { MAX_ATTACHMENTS, type AttachmentReference } from './attachmentTypes';
import { COMPUTER_REFERENCE_PREFIX } from './computerReferences';
import type { GuiEvent, Request } from './types';

const STORAGE_KEY = 'remoteai.gui.phone-threads.v1';

function readTarget(value: unknown): PhoneTarget {
  const target = value as Partial<PhoneTarget> | null;
  if (!isPhoneId(target?.deviceId) || typeof target.name !== 'string') throw new Error('Invalid request');
  const name = target.name.replace(/[\x00-\x1f\x7f]/gu, ' ').trim().slice(0, 160);
  return { deviceId: target.deviceId, name: name || target.deviceId };
}

export function targetAttachments(phone: PhoneTarget, attachments: AttachmentReference[] = []) {
  const path = COMPUTER_REFERENCE_PREFIX + phone.deviceId;
  const rest = attachments.filter(item => item.kind !== 'computer' || item.path !== path);
  if (rest.length >= MAX_ATTACHMENTS) {
    throw new Error(uiText('client.desktopComposerExtras.eachMessageCanHaveUpTo32AttachmentsOrConversation'));
  }
  return [{ kind: 'computer' as const, path, name: phone.name }, ...rest];
}

/** Only the computer running Codex owns this index. A one-off #@ mention never creates an association. */
export class PhoneThreads {
  private index?: Map<string, PhoneTarget>;
  private unsaved = new Set<string>();
  private pending = 0;
  private deferred: (() => void)[] = [];

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> | undefined) {}

  private load() {
    if (this.index) return this.index;
    try {
      const raw = this.storage()?.getItem(STORAGE_KEY);
      const rows: [string, PhoneTarget][] = JSON.parse(raw ?? '[]');
      this.index = new Map(rows.map(([id, phone]) => [id, readTarget(phone)]));
      return this.index;
    } catch { throw new Error(uiText('client.phoneChat.saveFailed')); }
  }

  get = (id: string) => this.load().get(id);
  matches = (id: string, phoneId?: string) => !this.unsaved.has(id) && this.get(id)?.deviceId === phoneId;
  get size() { return this.load().size + this.unsaved.size; }
  hasPhone(phoneId: string) {
    for (const target of this.load().values()) if (target.deviceId === phoneId) return true;
    return false;
  }

  private bind(id: string, phone: PhoneTarget) {
    const index = this.load();
    if (!id || index.has(id)) throw new Error(uiText('client.phoneChat.changed'));
    try {
      const storage = this.storage();
      if (!storage) throw new Error();
      storage.setItem(STORAGE_KEY, JSON.stringify([...index, [id, phone]]));
      index.set(id, phone);
      this.unsaved.delete(id);
    } catch {
      // An unpersisted thread must not accept a first message or fall back to ordinary PC delivery.
      this.unsaved.add(id);
      throw new Error(uiText('client.phoneChat.saveFailed'));
    }
  }

  /** The app-server can announce a thread before its start response gives us the ID. */
  announce(event: GuiEvent, publish: (value: GuiEvent) => void) {
    if (event.method === 'thread/started' && this.pending) this.deferred.push(() => publish(event));
    else publish(event);
  }

  async create<T>(phone: PhoneTarget, start: () => Promise<T>) {
    const target = readTarget(phone);
    this.load();
    this.pending++;
    try {
      const result = await start();
      const id = (result as { thread?: { id?: string } })?.thread?.id;
      if (!id) throw new Error(uiText('client.phoneChat.saveFailed'));
      this.bind(id, target);
      return result;
    } finally {
      if (--this.pending === 0) this.deferred.splice(0).forEach(publish => publish());
    }
  }

  /** Resolve by thread, including background queue delivery after the user switches devices. */
  prepare(request: Request): Request {
    if (request.operation !== 'send' && request.operation !== 'steer' && request.operation !== 'sendBatch') {
      return request;
    }
    if (this.unsaved.has(request.threadId)) throw new Error(uiText('client.phoneChat.saveFailed'));
    const target = this.get(request.threadId);
    if (!target) return request;
    if (request.operation === 'sendBatch') return { ...request, messages: request.messages.map(message =>
      ({ ...message, attachments: targetAttachments(target, message.attachments) })) };
    return { ...request, attachments: targetAttachments(target, request.attachments) };
  }
}

export const phoneThreads = new PhoneThreads(() => typeof localStorage === 'undefined' ? undefined : localStorage);
