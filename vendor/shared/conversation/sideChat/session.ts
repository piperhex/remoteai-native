import { conversation, reduceConversation } from '../events';
import { modelSelectionError, resolveModelSelection, type ModelSelection } from '../modelSelection';
import { validateChatImages, type DraftImage } from '../../remote-chat/attachments';
import type { ConnectionMode } from '../../remote-chat/protocol';
import type { Conversation, GuiEvent, Turn } from '../types';
import { SIDE_CHAT_EVENT, type CreatedSideChat, type SideChatAction, type SideChatClient,
  type SideChatEntry, type SideChatList, type SideChatOptions, type SideChatPage } from './protocol';

/** Keep drafts and in-flight sends scoped to the current client, even on a quick switch back. */
export class SideChatSessions {
  private readonly sessions = new Map<string, SideChatSession>();
  constructor(private readonly client: SideChatClient) {}

  get(parent: string) {
    let session = this.sessions.get(parent);
    if (!session) {
      session = new SideChatSession(this.client, parent);
      this.sessions.set(parent, session);
    }
    return session;
  }
}

type Issue = 'client.sideChat.openFailed' | 'client.sideChat.sendFailed' | 'client.sideChat.stopFailed';

interface Draft {
  draft: string;
  images: DraftImage[];
  selection?: ModelSelection;
}

const emptyDraft = (): Draft => ({ draft: '', images: [], selection: undefined });

type SideChatSettings = Pick<SideChatOptions, 'settings' | 'models' | 'enhanced'>;

/** A reconnect to a text-only host must still allow sending with the parent's settings. */
export function sideChatModel({ settings, models = [], enhanced = true }: SideChatSettings, choice?: ModelSelection) {
  const selection = resolveModelSelection(models, enhanced && choice ? choice : settings);
  const modelIssue = models.length ? modelSelectionError(models, selection) : null;
  return { selection, modelIssue };
}

interface Snapshot extends Draft {
  messages?: Conversation;
  loading: boolean;
  sending: boolean;
  stopping: boolean;
  issue?: Issue;
  unavailable?: boolean;
  older?: string | null;
  entries: SideChatEntry[];
  more?: string | null;
}

function messagesFor(id: string, turns: Turn[] = [], title?: string) {
  const question = turns[0]?.items.find(item => item.type === 'userMessage');
  const text = title || question?.content?.map(part => typeof part === 'string' ? part : part.text).join('') || '';
  // Mirror the host title limit before the first history refresh, including for the close button label.
  const preview = text.trim().replace(/\s+/gu, ' ').match(/^.{1,48}/u)?.[0] ?? '';
  return conversation({ id, turns, preview, updatedAt: 0, cwd: '' });
}

function prepend<T extends { id: string }>(before: T[], after: T[]) {
  const ids = new Set(after.map(row => row.id));
  return [...before.filter(row => !ids.has(row.id)), ...after];
}

/** A session is bound to one parent for its lifetime. It never invokes the main conversation controller. */
export class SideChatSession {
  private readonly listeners = new Set<() => void>();
  private readonly drafts = new Map<string, Draft>();
  private state: Snapshot;
  private revision = 0;
  private generation = 0;
  private reading?: symbol;
  private visible = false;

  constructor(private readonly client: SideChatClient, private readonly parent: string) {
    this.state = { entries: [], loading: Boolean(parent), sending: false, stopping: false, ...emptyDraft() };
  }

  // Keep only the active selection and drafts in memory when the parent changes.
  release = () => {
    if (this.state.sending || this.state.stopping) return;
    const id = this.state.messages?.thread.id;
    this.update({ entries: [], more: null, older: null, messages: id ? messagesFor(id) : undefined });
  };

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(change: Partial<Snapshot>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private request<T>(action: SideChatAction) {
    return this.client.request<T>({ operation: 'sideChat', threadId: this.parent, ...action });
  }

  private receive = (event: GuiEvent) => {
    if (event.method !== SIDE_CHAT_EVENT || event.params.threadId !== this.parent) return;
    const side = event.params.sideChat;
    const { messages } = this.state;
    if (!messages || !side || side.params.threadId !== messages.thread.id) return;
    this.revision++;
    this.update({ messages: reduceConversation(messages, side) });
  };

  activate = () => {
    if (!this.parent) return;
    const generation = ++this.generation;
    this.visible = true;
    let unsubscribe: (() => void) | undefined;
    const start = async () => {
      try {
        const stop = await this.client.subscribe(this.receive);
        if (generation !== this.generation) { stop(); return; }
        unsubscribe = stop;
        if (!this.state.sending) await this.refresh();
      } catch {
        if (generation === this.generation) this.update({ loading: false, issue: 'client.sideChat.openFailed' });
      }
    };
    void start();
    return () => { this.visible = false; this.generation++; this.reading = undefined; unsubscribe?.(); };
  };

  refresh = async () => {
    if (this.state.messages) return this.read();
    await this.list();
  };

  list = async (cursor?: string) => {
    const generation = this.generation;
    this.update({ loading: true, issue: undefined });
    try {
      const result = await this.request<SideChatList>({ action: 'list', cursor });
      if (generation !== this.generation) return;
      if (!result.supported) { this.update({ unavailable: true }); return; }
      this.update({ entries: cursor ? prepend(this.state.entries, result.data) : result.data,
        more: result.nextCursor, unavailable: false });
    } catch {
      if (generation === this.generation) this.update({ issue: 'client.sideChat.openFailed' });
    } finally {
      if (generation === this.generation) this.update({ loading: false });
    }
  };

  private edit(change: Partial<Draft>) {
    if (this.state.sending) return;
    const { draft, images, selection, messages } = this.state;
    const id = messages?.thread.id ?? '';
    const updated = { draft, images, selection, ...change };
    if (updated.draft || updated.images.length || updated.selection) this.drafts.set(id, updated);
    else this.drafts.delete(id);
    this.update(updated);
  }

  draft = (draft: string) => this.edit({ draft });
  chooseModel = (selection: ModelSelection) => this.edit({ selection });
  removeImage = (id: string) => this.edit({ images: this.state.images.filter(image => image.id !== id) });
  addImages = (additions: DraftImage[], mode?: ConnectionMode) => {
    const images = [...this.state.images, ...additions];
    validateChatImages(images.map(image => image.url), mode);
    this.edit({ images });
  };

  select = async (id?: string) => {
    if (this.state.sending || this.state.stopping || this.state.loading) return;
    if (id === this.parent) return;
    this.reading = undefined;
    this.update({ ...(this.drafts.get(id ?? '') ?? emptyDraft()), issue: undefined, older: null,
      messages: id ? messagesFor(id) : undefined });
    if (id) await this.read();
  };

  read = async (cursor?: string, silent = false) => {
    const sideId = this.state.messages?.thread.id;
    if (!sideId || !this.visible || (silent && (this.reading || this.state.loading))) return;
    const token = Symbol(sideId);
    this.reading = token;
    const revision = this.revision;
    if (!silent) this.update({ loading: true, issue: undefined });
    try {
      const page = await this.request<SideChatPage>({ action: 'read', sideId, cursor });
      if (this.reading !== token) return;
      if (page.thread.id !== sideId) throw new Error('Invalid side chat');
      const current = this.state.messages?.turns ?? [];
      const incoming = page.thread.turns;
      // Do not replace a newer delta with an older snapshot or lose an earlier page on reconnect.
      const turns = cursor || revision !== this.revision ? prepend(incoming, current) : prepend(current, incoming);
      this.update({ messages: messagesFor(sideId, turns, this.state.messages?.thread.preview),
        older: cursor || !current.length ? page.nextCursor : this.state.older });
    } catch {
      if (this.reading === token && !silent) this.update({ issue: 'client.sideChat.openFailed' });
    } finally {
      if (this.reading === token) {
        this.reading = undefined;
        if (!silent) this.update({ loading: false });
      }
    }
  };

  send = async (options: SideChatSettings & Pick<SideChatOptions, 'cwd' | 'mode'>) => {
    const { cwd, enhanced = true, mode } = options;
    const text = this.state.draft.trim();
    const images = this.state.images.map(image => image.url);
    if ((!text && !images.length) || !this.parent || !this.visible || this.state.sending || this.state.unavailable
      || this.state.loading || this.state.messages?.activeTurn) return;
    const { selection, modelIssue } = sideChatModel(options, this.state.selection);
    if ((!enhanced && images.length) || modelIssue) return;
    this.update({ sending: true, issue: undefined });
    const model = selection.model || undefined;
    const tools = enhanced ? { localTools: true } : {};
    try {
      validateChatImages(images, mode);
      let sideId = this.state.messages?.thread.id;
      if (!sideId) {
        const created = await this.request<CreatedSideChat>({ action: 'create', model, cwd, ...tools });
        if (!created.supported) { this.update({ unavailable: true }); return; }
        if (!created.id || created.id === this.parent) throw new Error('Invalid side chat');
        sideId = created.id;
        const draft = this.drafts.get('');
        if (draft) this.drafts.set(sideId, draft);
        this.drafts.delete('');
        this.update({ messages: messagesFor(sideId, [], text) });
      }
      const generation = this.generation;
      const { turn } = await this.request<{ turn: Turn }>({ action: 'send', sideId, text, model, ...tools,
        ...(images.length ? { images } : {}), effort: selection.effort || undefined });
      if (!turn?.id) throw new Error('Invalid side turn');
      const sent = { ...emptyDraft(), selection: this.state.selection };
      if (sent.selection) this.drafts.set(sideId, sent);
      else this.drafts.delete(sideId);
      this.update(sent);
      const current = this.state.messages!;
      if (!current.turns.some(row => row.id === turn.id)) {
        this.update({ messages: reduceConversation(current, { method: 'turn/started',
          params: { threadId: sideId, turn } }) });
      }
      // A reopened drawer skipped its initial read while sending. Recover missed events without resending.
      if (generation !== this.generation && this.state.messages?.activeTurn === turn.id) {
        void this.read(undefined, true);
      }
    } catch {
      this.update({ issue: 'client.sideChat.sendFailed' });
    } finally {
      this.update({ sending: false });
    }
  };

  stop = async () => {
    const sideId = this.state.messages?.thread.id;
    const turnId = this.state.messages?.activeTurn;
    if (!this.visible || !sideId || !turnId || this.state.stopping) return;
    this.update({ stopping: true, issue: undefined });
    try {
      await this.request({ action: 'interrupt', sideId, turnId });
      if (this.state.messages?.activeTurn === turnId) await this.read(undefined, true);
    } catch {
      this.update({ issue: 'client.sideChat.stopFailed' });
    } finally {
      this.update({ stopping: false });
    }
  };
}
