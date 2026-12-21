import { MAX_FRAME_BYTES, parseMessage, type LoungeDraft, type LoungeMessage,
  type LoungeSession, type LoungeSnapshot } from './types';
import { avatarData } from './avatar';
import { browserLoungeRuntime, type LoungeRuntime } from './runtime';
import { historyKey, historyScope, historyPage, historyPosition, recentMessages, RECENT_MESSAGE_LIMIT,
  type HistoryPage, type HistoryQuery } from './archive';
import { searchLoungeHistory } from './history';
import { mergeContact, messageConversation, type LoungeContact } from './contacts';
import { LoungeContactSync } from './contactSync';
import { LoungeDirectDelivery } from './directDelivery';
import { LoungeDeliveryTransport } from './deliveryTransport';
import { LoungeDirectState } from './directState';
import { authorize, AUTH_TIMEOUT_MS } from './authorize';
import { isCurrentDirect, removedConversation } from './removeConversation';
import { needsDeliveryWork } from './delivery';
import { LoungeProfiles } from './profiles';
import type { LoungeReply } from './reply';
import { LoungeAccountLookup, recentSpeakers } from './accountLookup';
import { LoungeSubmissions } from './submissions';
import { LoungeDeviceSync } from './deviceSync';
import { synchronizedSnapshot } from './syncSnapshot';
import { notificationSettingsUpdate, notificationUnread } from './notificationSettings';
import { LoungeAttachmentManager } from './attachmentManager';
import { ImageGrantRenewal } from './imageGrantRenewal';
import { LoungeGroupSender } from './groupAttempts';
import { LoungeGroupHistory } from './groupHistory';
import { ReconnectBackoff } from '../realtime/reconnectBackoff';
import { parseClientVersion } from './clientVersion';
import { LoungeGroupReadViewport, type GroupReadViewing, type GroupReadVisibility } from './groupReadViewport';
import { LoungeDeletions } from './deletions';
import { LoungeHistoryRemovals } from './historyRemovals';
import { clearConversationHistory, deleteHistoryMessages } from './historyRemovalActions';
import { historyRemovalSnapshot } from './historyRemovalSnapshot';
import { BookmarkChannel } from '../browser/bookmarks/channel';
import { UnreadDirectMessages } from './unreadDirectMessages';
import { browserChatSocket, type ChatSocket } from '../remote-chat/client/socket';

const HEARTBEAT_MS = 20_000;
const STALE_MS = 65_000;
const AUTH_RENEW_MS = 4 * 60_000;

/** Owns the live connection and recent messages; optional storage archives received content locally. */
export class LoungeController {
  private state: LoungeSnapshot;
  private listeners = new Set<() => void>();
  private socket?: ChatSocket;
  private running = false;
  private connecting = false;
  private viewing = false;
  private generation = 0;
  private readonly backoff: ReconnectBackoff;
  private received = 0;
  private authorized = 0;
  private renewing = false;
  private renewalStarted = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private readonly submissions = new LoungeSubmissions();
  private unsubscribe?: () => void;
  private unsubscribeRemovals?: () => void;
  private lifecycle = 0;
  private writes: Promise<void> = Promise.resolve();
  private groupHistory?: LoungeGroupHistory;
  private historyFailures = 0;
  private imageReceipts = false;
  private recent: LoungeMessage[] = [];
  private readonly unreadDirect?: UnreadDirectMessages;
  private readonly directNotifications = new Set<() => void>();
  private watched = '';
  private readonly directState = new LoungeDirectState();
  private historyEpoch = 0;
  private readonly profiles: LoungeProfiles;
  private readonly delivery: LoungeDirectDelivery;
  private readonly transport = new LoungeDeliveryTransport();
  private readonly imageGrants = new ImageGrantRenewal({ self: () => this.state.user?.id,
    randomId: () => this.runtime.randomId(), find: key => this.findMessage(key),
    send: frame => this.state.status === 'connected' && this.transport.send(this.socket, frame) });
  private readonly groupViewport = new LoungeGroupReadViewport({
    enabled: () => this.running && this.runtime.isVisible() && this.state.status === 'connected'
      && this.state.groupReadsAvailable === true && !this.state.conversation,
    read: messages => this.delivery.read(messages),
  });
  private readonly accountLookup = new LoungeAccountLookup();
  private readonly contactSync: LoungeContactSync;
  private readonly deviceSync: LoungeDeviceSync;
  private readonly deletions: LoungeDeletions;
  private readonly historyRemovals: LoungeHistoryRemovals;
  private deletionWrites: Promise<void> = Promise.resolve();
  private localReady = false;
  private restoringLocal = false;
  readonly attachments: LoungeAttachmentManager;
  private readonly groupSender: LoungeGroupSender;
  readonly bookmarks = new BookmarkChannel(frame => this.state.status === 'connected'
    && this.transport.send(this.socket, frame), () => this.runtime.randomId());

  constructor(private readonly session?: LoungeSession, private readonly runtime: LoungeRuntime = browserLoungeRuntime) {
    if (session?.trackUnreadDirectMessages) this.unreadDirect = new UnreadDirectMessages();
    this.backoff = new ReconnectBackoff({ maximumMs: 15_000, random: runtime.retryRandom });
    this.profiles = new LoungeProfiles(session?.avatars);
    this.deletions = new LoungeDeletions(session?.history);
    this.historyRemovals = new LoungeHistoryRemovals({ store: session?.history, flush: () => this.writes,
      lifecycle: () => this.lifecycle, removed: entries => this.historyRemoved(entries) });
    this.attachments = new LoungeAttachmentManager({ session, randomId: runtime.randomId, renewal: this.imageGrants,
      send: frame => this.state.status === 'connected' && this.transport.send(this.socket, frame) });
    this.groupSender = new LoungeGroupSender({ store: session?.history?.groupAttempts,
      attachments: this.attachments, randomId: runtime.randomId,
      submit: (draft, id, retry, imagePreview) => this.submit(
        { type: 'message', ...draft, imagePreview, ...(retry && { groupRetry: true }) }, draft, id) });
    this.state = { status: session ? 'connecting' : 'signed-out', messages: [], unread: 0,
      policy: { moderator: false, mutedUntil: null }, historyRevision: 0, historyError: false,
      contacts: [], blocked: [], directAvailable: false, conversation: '', unreadByConversation: {} };
    this.deviceSync = new LoungeDeviceSync({ session, deviceId: runtime.randomId,
      flush: async () => { await this.deletionWrites; await this.historyRemovals.flush(); await this.writes; },
      restored: messages => this.restoreSynchronized(messages),
      accept: message => this.isCurrentMessage(message),
      deletions: { page: after => this.deletions.page(after),
        apply: entries => this.applyDeletions(entries) },
      removals: this.historyRemovals,
      error: failed => { if (this.running) this.update({ deviceSyncError: failed }); } });
    this.contactSync = new LoungeContactSync({ snapshot: () => this.state, update: change => this.update(change),
      persist: contact => this.persistContact(contact), watch: () => this.syncWatch(),
      profile: user => this.profiles.user(user), account: session?.account,
      deleted: peer => this.deletions.time(peer) > 0 && !this.state.contacts.some(value => value.direct
        && value.user.id === peer),
      send: frame => this.state.status === 'connected' && this.transport.send(this.socket, frame) });
    this.delivery = new LoungeDirectDelivery({
      self: () => this.state.user,
      enabled: () => this.running && this.state.status === 'connected' && this.state.directAvailable,
      groupEnabled: () => this.state.groupReadsAvailable === true,
      imageReceipts: () => this.imageReceipts,
      online: id => this.state.contacts.some(contact => contact.user.id === id && contact.online === true),
      readable: message => message.groupReceipt && !message.recipient ? this.groupViewport.readable(message)
        : this.canRead() && message.conversation === this.state.conversation,
      allowed: message => this.allowDelivery(message),
      find: key => this.findMessage(key), page: query => query.pendingOnly && !this.session?.history?.get
        ? Promise.resolve({ messages: [] }) : this.searchHistory(query),
      permission: peer => this.directState.permission(peer),
      generation: peer => this.directState.generation(peer), ready: peer => this.directState.ready(peer),
      createdAt: peer => Math.max(Date.now(), this.deletions.time(peer) + 1, this.historyRemovals.cutoff(peer) + 1),
      publish: (message, fresh) => this.publishDirect(message, fresh),
      preview: message => this.attachments.previews.prepare(message.id, message.recipient?.id, message.attachments),
      fetchImages: async message => {
        await Promise.all(message.attachments?.filter(file => file.kind === 'image')
          .map(file => this.attachments.image(file, message)) ?? []);
      },
      transmit: frame => this.state.status === 'connected' && this.transport.send(this.socket, frame),
      error: () => this.update({ historyError: true }),
    });
  }
  snapshot = () => this.state;
  unreadDirectNotifications() { return this.unreadDirect?.notifications() ?? []; }
  subscribeDirectNotifications(listener: () => void) {
    this.directNotifications.add(listener);
    return () => { this.directNotifications.delete(listener); };
  }
  recentSpeakers = (after = -Infinity) => recentSpeakers(this.recent, this.state.user?.id, after)
    .map(user => this.profiles.user(user));
  get historyScope() {
    return historyScope(this.session?.baseUrl ?? '',
      this.session?.account ?? this.session?.userId ?? this.state.user?.id ?? '');
  }
  findAccount(query: string, signal: AbortSignal) {
    if (this.state.status !== 'connected' || !this.state.directAvailable
      || !this.state.accountLookupAvailable || !this.socket) {
      return Promise.reject(new Error('client.lounge.accountLookupFailed'));
    }
    return this.accountLookup.find({ socket: this.socket, id: this.runtime.randomId(), query, signal })
      .then(user => this.profiles.user(user));
  }
  /** Prefer the latest incoming unread message for private conversation previews. */
  conversationPreview(conversation: string) {
    const unread = !!conversation && (this.state.unreadByConversation[conversation] ?? 0) > 0;
    for (let index = this.recent.length - 1; index >= 0; index--) {
      const message = this.recent[index];
      if ((message.conversation ?? '') !== conversation) continue;
      if (unread && (message.sender.id === this.state.user?.id || message.delivery?.status === 'read')) continue;
      return message;
    }
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  private update(value: Partial<LoungeSnapshot>) {
    if (value.blocked || value.mutedConversations) this.unreadDirect?.discardPeers(value.blocked, value.mutedConversations);
    this.state = this.profiles.decorate({ ...this.state, ...value });
    this.state.unread = notificationUnread(this.state);
    this.listeners.forEach(listener => listener());
  }

  start() {
    if (this.running || !this.session) return;
    this.running = true;
    this.lifecycle++;
    if (this.session.history) this.groupHistory = new LoungeGroupHistory(this.session.history,
      commit => this.archiveGroup(commit));
    this.unsubscribe = this.runtime.subscribe(this.wake);
    this.heartbeat = setInterval(this.tick, HEARTBEAT_MS);
    void this.restoreLocalState();
  }
  private async restoreLocalState() {
    if (this.restoringLocal || this.localReady) return;
    this.restoringLocal = true;
    const lifecycle = this.lifecycle;
    const current = () => this.running && lifecycle === this.lifecycle;
    try {
      await this.deletions.restore(current);
      if (!current()) return;
      this.unsubscribeRemovals ??= this.session?.history?.removals?.subscribe?.(() => {
        if (current()) this.queueWrite(() => this.historyRemovals.refresh(current));
      });
      await this.historyRemovals.restore(current);
      if (!current()) return;
      this.localReady = true;
      this.update({ deletedConversations: this.deletions.snapshot(), historyError: false });
      this.delivery.start();
      void this.restoreHistory(); void this.restoreContacts(); void this.connect();
    } catch { if (current()) this.update({ historyError: true }); }
    finally { if (current()) this.restoringLocal = false; }
  }
  stop() {
    this.attachments.stop();
    this.deviceSync.stop();
    this.delivery.stop();
    this.running = false;
    this.groupHistory = undefined;
    this.localReady = false; this.restoringLocal = false;
    this.lifecycle++;
    this.generation++;
    this.connecting = false;
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.unsubscribeRemovals?.();
    this.unsubscribeRemovals = undefined;
    this.disconnect();
    this.recent = [];
    this.unreadDirect?.clear();
    this.directState.clear();
    this.deletions.clear();
    this.historyRemovals.clear();
    this.groupViewport.clear();
    this.profiles.clear();
    this.update({ messages: [], unread: 0, user: undefined, policy: { moderator: false, mutedUntil: null },
      status: this.session ? 'connecting' : 'signed-out', historyError: false, historyRetrying: false,
      contactsSyncError: false,
      deviceSyncError: false,
      groupReadsAvailable: false,
      onlineCount: undefined,
      contacts: [], blocked: [], directAvailable: false, directResetAvailable: false,
      accountLookupAvailable: false, namesAvailable: false,
      notificationSettingsAvailable: false, mutedConversations: [],
      conversation: '', unreadByConversation: {}, deletedConversations: {} });
  }
  setViewing(viewing: boolean) { this.viewing = viewing; this.markRead(); }
  setGroupViewing(viewing: GroupReadViewing) { this.groupViewport.setViewing(viewing); }
  setGroupMessageVisible(visibility: GroupReadVisibility) { this.groupViewport.observe(visibility); }
  setGroupReadOverlay(key: string, blocked: boolean) { this.groupViewport.overlay(key, blocked); }
  private canRead() { return this.viewing && this.runtime.isVisible(); }
  private allowDelivery(message: LoungeMessage) {
    if (!this.isCurrentMessage(message)) return false;
    if (message.conversation && !this.directState.ready(message.conversation)) return false;
    return message.delivery?.direction === 'incoming' ? !this.state.blocked.includes(message.sender.id)
      : !this.state.policy.mutedUntil || Date.parse(this.state.policy.mutedUntil) <= Date.now();
  }
  private markRead() {
    if (this.canRead()) this.delivery.read(this.state.messages.filter(message => !!message.recipient));
    this.groupViewport.refresh();
    if (!this.canRead()) return;
    const clearedAlerts = this.unreadDirect?.readConversation(this.state.conversation);
    if (!clearedAlerts && !this.state.unreadByConversation[this.state.conversation]) return;
    const unreadByConversation = { ...this.state.unreadByConversation, [this.state.conversation]: 0 };
    this.update({ unreadByConversation, unread: Object.values(unreadByConversation).reduce((sum, n) => sum + n, 0) });
  }
  private wake = () => {
    if (!this.running) return;
    if (!this.localReady) { void this.restoreLocalState(); return; }
    this.deviceSync.retry();
    this.attachments.retryNow();
    this.markRead();
    if (this.socket && Date.now() - this.received > STALE_MS) this.disconnect();
    if (!this.socket) { clearTimeout(this.retry); void this.connect(); }
  };
  private tick = () => {
    if (!this.socket || !this.running) return;
    if (Date.now() - this.received > STALE_MS
      || this.renewalStarted && Date.now() - this.renewalStarted > AUTH_TIMEOUT_MS) {
      this.disconnect(); this.schedule(); return;
    }
    if (this.state.status !== 'connected') return;
    try { this.socket.send(JSON.stringify({ type: 'ping' })); } catch { this.disconnect(); this.schedule(); }
    if (Date.now() - this.authorized >= AUTH_RENEW_MS) void this.renew();
  };
  private schedule() {
    if (!this.running) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { this.retry = undefined; void this.connect(); }, this.backoff.next());
  }
  private async connect() {
    if (!this.running || !this.session || this.socket || this.connecting) return;
    this.connecting = true;
    const generation = ++this.generation;
    this.update({ status: 'connecting' });
    try {
      const credentials = await authorize(this.session);
      if (!this.running || generation !== this.generation) return;
      const url = new URL(`${this.session.baseUrl.replace(/\/+$/, '')}/lounge/socket`);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = (this.session.createSocket ?? browserChatSocket)(url.toString());
      this.socket = socket;
      this.received = Date.now();
      this.renewalStarted = Date.now();
      socket.onopen = () => {
        if (this.socket === socket) socket.send(JSON.stringify({
          type: 'authenticate', ticket: credentials.ticket, direct: true, receipts: true,
          imageKeyV1: this.attachments.previews.publicKey(),
          groupImageKeyV1: this.attachments.previews.publicKey(true),
          groupAcks: true, groupReads: true, avatarCache: true,
          clientVersion: parseClientVersion(this.session?.clientVersion),
          clientPlatform: this.session?.clientPlatform }));
      };
      socket.onmessage = event => { if (this.socket === socket) this.receive(event.data); };
      socket.onerror = () => { if (this.socket === socket) { this.disconnect(); this.schedule(); } };
      socket.onclose = () => { if (this.socket === socket) { this.disconnect(); this.schedule(); } };
    } catch { if (this.running && generation === this.generation) this.schedule(); }
    finally { if (generation === this.generation) this.connecting = false; }
  }
  private async renew() {
    if (this.renewing || !this.session || !this.socket) return;
    this.renewing = true;
    const socket = this.socket;
    try {
      const credentials = await authorize(this.session);
      if (socket !== this.socket || !this.running) return;
      socket.send(JSON.stringify({ type: 'authenticate', ticket: credentials.ticket,
        imageKeyV1: this.attachments.previews.publicKey(),
        groupImageKeyV1: this.attachments.previews.publicKey(true),
        direct: true, receipts: true, groupAcks: true, groupReads: true, avatarCache: true,
        clientVersion: parseClientVersion(this.session.clientVersion), clientPlatform: this.session.clientPlatform }));
      this.renewalStarted = Date.now();
    } catch { if (this.socket === socket) { this.disconnect(); this.schedule(); } }
    finally { this.renewing = false; }
  }
  private disconnect() {
    this.attachments.previews.disconnect();
    this.imageGrants.disconnect();
    this.contactSync.disconnect();
    this.accountLookup.disconnect();
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onclose = socket.onmessage = socket.onopen = socket.onerror = null;
      socket.close();
    }
    this.renewalStarted = 0;
    this.submissions.disconnect();
    this.bookmarks.disconnect();
    this.watched = '';
    this.profiles.disconnect();
    this.directState.disconnect();
    if (this.running) this.update({ status: 'connecting', onlineCount: undefined,
      contacts: this.state.contacts.map(contact => ({ ...contact, online: undefined })) });
  }
  private receive(data: unknown) {
    if (typeof data !== 'string' || data.length > MAX_FRAME_BYTES) return;
    let frame: Record<string, unknown>;
    try { frame = JSON.parse(data) as Record<string, unknown>; } catch { return; }
    if (!frame || typeof frame !== 'object') return;
    this.received = Date.now();
    if (this.bookmarks.receive(frame)) return;
    if (this.imageGrants.receive(frame)) return;
    if (this.attachments.previews.receive(frame)) return;
    const notifications = notificationSettingsUpdate(this.state, frame);
    if (notifications) this.update(notifications);
    if (frame.type === 'accepted') {
      const message = this.submissions.accepted(frame);
      if (message && this.state.status === 'connected') {
        this.attachments.confirmed(message);
        this.append(message);
      }
      return;
    }
    if (this.accountLookup.receive(frame)) return;
    if (this.contactSync.receive(frame)) return;
    if (frame.type === 'client-versions') {
      if (this.profiles.receiveVersions(frame.users)) this.update({});
      return;
    }
    if (frame.type === 'profiles') { this.receiveProfiles(frame.profiles); return; }
    if (frame.type === 'names') { this.receiveProfiles(frame, true); return; }
    if (frame.type === 'direct-permissions') { this.directState.receive(frame); return; }
    if (frame.type === 'rejected') this.delivery.reject(frame);
    if (frame.type === 'policy' || frame.type === 'ready') this.receivePolicy(frame.policy);
    if (['policy', 'ready', 'presence'].includes(String(frame.type)) && this.state.policy.moderator) {
      const count = frame.onlineCount;
      if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) this.update({ onlineCount: count });
    }
    if (frame.type === 'privacy' || frame.type === 'ready') this.contactSync.privacy(frame.blocked);
    if (frame.type === 'contacts') this.contactSync.presence(frame.contacts);
    if (frame.type === 'receipt' || frame.type === 'receipt-confirm' || frame.type === 'image-pending'
      || frame.type === 'group-read' || frame.type === 'group-read-confirm' || frame.type === 'group-receipt-rejected') {
      this.delivery.receipt(frame); return;
    }
    if (frame.type === 'moderated' || frame.type === 'updated' || frame.type === 'rejected') {
      if (!this.submissions.has(String(frame.id))) return;
      if (frame.type === 'updated' && typeof frame.userId === 'string' && typeof frame.generation === 'number') {
        this.directState.receive({ states: { [frame.userId]: 'new' }, generations: { [frame.userId]: frame.generation } });
      }
      this.submissions.finish(String(frame.id), frame.type === 'rejected' ? new Error([
        'client.lounge.muted', 'client.lounge.directUnavailable',
        'client.lounge.awaitingReply', 'client.lounge.attachmentLimit'].includes(String(frame.code))
        ? String(frame.code) : 'client.lounge.actionFailed') : undefined);
      return;
    }
    if (frame.type === 'ready') {
      const user = frame.user as LoungeSnapshot['user'];
      if (!user || typeof user.id !== 'string' || typeof user.account !== 'string') return;
      this.imageReceipts = frame.imageReceipts === true;
      this.authorized = Date.now(); this.backoff.reset(); this.renewalStarted = 0;
      this.attachments.ready(frame.attachments === true);
      this.attachments.previews.ready(user.id, frame);
      this.profiles.ready(user, frame.profiles === true, frame.names === true, frame.avatarCache === true);
      this.directState.resetAvailable = frame.directReset === true;
      this.update({ status: 'connected', user, historyRevision: this.state.historyRevision + 1,
        attachmentsAvailable: frame.attachments === true,
        groupReadsAvailable: frame.groupReads === true,
        directAvailable: frame.direct === true && frame.receipts === true,
        accountLookupAvailable: frame.accountLookup === true,
        namesAvailable: frame.names === true,
        directResetAvailable: frame.directReset === true,
        contacts: this.state.contacts.filter(contact => contact.user.id !== user.id) });
      this.contactSync.ready(frame.savedContacts === true);
      this.bookmarks.ready(frame.bookmarks === true, frame.browserData === true);
      this.deviceSync.ready(user.id, frame.deviceSync === true);
      this.syncWatch(); return;
    }
    const { imagePreview, ...content } = frame;
    const message = parseMessage(content);
    if (!message || this.state.status !== 'connected') return;
    if (message.recipient && !this.directState.accept(message,
      messageConversation(message, this.state.user?.id ?? ''))) return;
    if (!this.state.blocked.includes(message.sender.id)) this.attachments.previews.accept(message, imagePreview);
    if (message.sender.id === this.state.user?.id) this.attachments.confirmed(message);
    if (message.recipient && message.receipts || message.groupReceipt && this.state.groupReadsAvailable) {
      const own = message.sender.id === this.state.user?.id;
      if (this.state.blocked.includes(message.sender.id)
        || !own && message.recipient && message.recipient.id !== this.state.user?.id) return;
      this.delivery.receive({ ...message, delivery: undefined,
        conversation: messageConversation(message, this.state.user?.id ?? '') });
      return;
    }
    // Batch stores distinguish a peer tab's copy of this very broadcast from an earlier delivery.
    if (frame.groupRetry === true && !message.recipient && message.sender.id !== this.state.user?.id
      && !this.session?.history?.saveGroup) {
      const lifecycle = this.lifecycle;
      void this.findMessage(historyKey(message)).then(saved => {
        if (!saved && this.lifecycle === lifecycle) this.append(message);
      }).catch(() => this.update({ historyError: true }));
    } else this.append(message);
  }
  private append(message: LoungeMessage, archived = false) {
    const own = message.sender.id === this.state.user?.id;
    if (this.state.blocked.includes(message.sender.id)) return;
    if (message.recipient && !own && message.recipient.id !== this.state.user?.id) return;
    if (!archived || own) this.attachments.prefetch(message.attachments, message);
    const conversation = messageConversation(message, this.state.user?.id ?? '');
    message = { ...message, conversation: conversation || undefined };
    if (!this.isCurrentMessage(message)) return;
    if (own) this.attachments.published(message);
    if (own) this.submissions.finish(message.id);
    const duplicate = (item: LoungeMessage) => item.id === message.id && item.sender.id === message.sender.id;
    if (this.recent.some(duplicate)) return;
    // The server confirms a send independently, but ordinary broadcasts have no replay on reconnect.
    if (!archived && !message.recipient && !message.groupReceipt && this.groupHistory) {
      if (this.state.messages.some(duplicate)) return;
      this.groupHistory.add(message);
      return;
    }
    this.publishMessages([message]);
    if (!archived) this.archive(message);
  }
  private publishMessages(incoming: LoungeMessage[], committed = false) {
    this.recent = recentMessages([...this.recent, ...incoming]);
    const senders = new Map(incoming.map(message => [message.sender.id, message.sender]));
    const visible = incoming.filter(message => (message.conversation ?? '') === this.state.conversation);
    const messages = recentMessages([...this.state.messages, ...visible]).map(message => {
      const sender = senders.get(message.sender.id);
      return sender && sender !== message.sender ? { ...message, sender } : message;
    });
    const unreadByConversation = { ...this.state.unreadByConversation };
    const canRead = this.canRead();
    for (const message of incoming) {
      const conversation = message.conversation ?? '';
      if (message.sender.id === this.state.user?.id || (canRead && conversation === this.state.conversation)) continue;
      unreadByConversation[conversation] = (unreadByConversation[conversation] ?? 0) + 1;
      if (message.recipient && conversation && !this.state.mutedConversations?.includes(conversation)
        && message.delivery?.status !== 'read') {
        this.unreadDirect?.add(message);
        this.directNotifications.forEach(notify => notify());
      }
    }
    this.update({ messages, unreadByConversation, ...(committed && { historyRevision: this.state.historyRevision + 1 }),
      unread: Object.values(unreadByConversation).reduce((sum, n) => sum + n, 0) });
    for (const message of incoming) {
      const user = message.sender.id === this.state.user?.id ? message.recipient : message.sender;
      if (user) this.contactSync.remember({ user, direct: !!message.recipient,
        ...(message.recipient ? { lastMessageAt: Date.parse(message.sentAt) } : {}) });
    }
  }
  private archiveGroup(commit: () => Promise<LoungeMessage[]>) {
    const lifecycle = this.lifecycle;
    this.queueWrite(async () => {
      const saved = await commit();
      if (!this.running || lifecycle !== this.lifecycle) return;
      // A concurrent restore may have read this very batch. It displays rows without counting live unread.
      const known = new Set(this.recent.map(historyKey));
      const messages = saved.filter(message => !known.has(historyKey(message)) && this.isCurrentMessage(message)
        && !this.state.blocked.includes(message.sender.id));
      if (!messages.length) return;
      for (const message of messages) this.deviceSync.changed(message);
      this.publishMessages(messages, true);
    });
  }
  private archive(message: LoungeMessage) {
    const store = this.session?.history;
    if (!store) return;
    const lifecycle = this.lifecycle;
    return this.queueWrite(async () => {
      await store.save(message);
      if (this.running && lifecycle === this.lifecycle) {
        this.deviceSync.changed(message);
        this.update({ historyRevision: this.state.historyRevision + 1 });
      }
    });
  }
  private queueWrite(operation: () => Promise<void>) {
    const lifecycle = this.lifecycle;
    const write = this.writes.then(operation);
    this.writes = write.catch(() => {
      if (!this.running || lifecycle !== this.lifecycle) return;
      this.historyFailures++;
      if (!this.state.historyError) this.update({ historyError: true });
    });
    return write;
  }
  private async findMessage(key: string) {
    await this.writes;
    const memory = [...this.state.messages, ...this.recent].find(message => historyKey(message) === key)
      ?? this.groupHistory?.failedMessage(key);
    const message = await this.session?.history?.get?.(key) ?? memory;
    return message && this.isCurrentMessage(message) ? message : undefined;
  }
  retryDeviceSync() { this.deviceSync.retry(); }
  private restoreSynchronized(messages: LoungeMessage[]) {
    if (!this.running) return;
    messages = messages.filter(message => this.isCurrentMessage(message));
    this.delivery.restoreGroups(messages);
    this.clearSyncedDirectAlerts(messages);
    const merged = synchronizedSnapshot(this.state, messages, this.recent);
    this.recent = merged.recent; this.update(merged.change);
    for (const message of messages) {
      const user = message.sender.id === this.state.user?.id ? message.recipient : message.sender;
      if (user) this.contactSync.remember({ user, direct: !!message.recipient,
        ...(message.recipient ? { lastMessageAt: Date.parse(message.sentAt) } : {}) });
    }
    this.markRead();
  }
  private clearSyncedDirectAlerts(messages: LoungeMessage[]) {
    if (!this.unreadDirect) return;
    for (const message of messages) {
      if (message.delivery?.direction === 'incoming' && message.delivery.status === 'read') {
        this.unreadDirect.read(message);
      }
    }
  }
  private async publishDirect(message: LoungeMessage, fresh: boolean) {
    const lifecycle = this.lifecycle;
    if (!this.isCurrentMessage(message)) throw new Error('client.lounge.conversationReset');
    await this.archive(message);
    if (this.lifecycle !== lifecycle || !this.isCurrentMessage(message)) throw new Error('client.lounge.sendFailed');
    if (fresh) this.append(message, true);
    else {
      this.clearSyncedDirectAlerts([message]);
      const replace = (previous: LoungeMessage) => historyKey(previous) === historyKey(message) ? message : previous;
      this.recent = this.recent.map(replace);
      this.update({ messages: this.state.messages.map(replace) });
    }
  }
  imageLoaded(message: LoungeMessage) { this.delivery.resumeImages(message); }
  private async restoreHistory() {
    const store = this.session?.history;
    if (!store) return;
    const lifecycle = this.lifecycle;
    const conversation = this.state.conversation;
    const epoch = this.historyEpoch;
    try {
      const page = await store.page({ query: '', limit: RECENT_MESSAGE_LIMIT, conversation });
      page.messages = page.messages.filter(message => this.isCurrentMessage(message));
      if (!this.running || lifecycle !== this.lifecycle || conversation !== this.state.conversation
        || epoch !== this.historyEpoch) return;
      const restoredUser = this.state.user ?? page.messages.flatMap(message => [message.sender, message.recipient])
        .find(user => user && (this.session?.userId ? user.id === this.session.userId
          : user.account === this.session?.account));
      this.update({ user: restoredUser, messages: recentMessages([...page.messages.reverse(), ...this.state.messages]) });
      for (const message of page.messages) {
        if (message.sender.id !== this.state.user?.id) this.contactSync.remember({ user: message.sender,
          direct: !!message.recipient });
      }
      this.markRead();
      return true;
    } catch {
      if (this.running && lifecycle === this.lifecycle) this.update({ historyError: true });
    }
  }
  async searchHistory(query: HistoryQuery, options: { committedOnly?: boolean } = {}): Promise<HistoryPage> {
    query = { ...query, conversation: query.conversation ?? (query.pendingOnly ? undefined : this.state.conversation) };
    if (!options.committedOnly) await this.writes;
    if (this.session?.history) {
      const page = await this.session.history.page(query);
      return { ...page, messages: page.messages.filter(message => this.isCurrentMessage(message))
        .map(this.profiles.message) };
    }
    const recent = recentMessages([...this.recent, ...this.state.messages]);
    const matches = searchLoungeHistory(recent, query.query).filter(message => {
      if (query.conversation !== undefined && (message.conversation ?? '') !== query.conversation) return false;
      if (query.pendingOnly && !needsDeliveryWork(message.delivery)) return false;
      const position = historyPosition(message);
      if (query.after && (position.time < query.after.time
        || position.time === query.after.time && position.key <= query.after.key)) return false;
      return !query.before || position.time < query.before.time
        || position.time === query.before.time && position.key < query.before.key;
    }).sort((a, b) => {
      const first = historyPosition(a); const second = historyPosition(b);
      const order = second.time - first.time || (first.key < second.key ? 1 : -1);
      return query.after ? -order : order;
    });
    return historyPage(matches.map(this.profiles.message), query);
  }
  async lookupMessage(reference: Pick<LoungeReply, 'id' | 'senderId'>, conversation = this.state.conversation) {
    const key = JSON.stringify([reference.senderId, reference.id]);
    const message = [...this.state.messages, ...this.recent].find(item => historyKey(item) === key)
      ?? this.groupHistory?.failedMessage(key)
      ?? await this.session?.history?.get?.(key);
    return message && this.isCurrentMessage(message) && (message.conversation ?? '') === conversation
      ? this.profiles.message(message) : undefined;
  }
  async retryHistory() {
    if (!this.running || this.state.historyRetrying) return;
    const lifecycle = this.lifecycle;
    this.update({ historyRetrying: true });
    try {
      if (!this.localReady) { await this.restoreLocalState(); return; }
      await this.retryWrites(lifecycle);
    } finally {
      if (this.running && this.lifecycle === lifecycle) this.update({ historyRetrying: false });
    }
  }
  private async retryWrites(lifecycle: number) {
    await this.writes;
    if (this.lifecycle !== lifecycle) return;
    const failures = this.historyFailures;
    if (this.session?.history?.removals?.subscribe) {
      this.queueWrite(() => this.historyRemovals.refresh(() => this.lifecycle === lifecycle));
    }
    this.groupHistory?.retry(this.retainsHistory);
    for (const message of recentMessages([...this.recent, ...this.state.messages])) {
      if (message.recipient || message.groupReceipt) this.archive(message);
    }
    for (const contact of this.state.contacts) this.persistContact(contact);
    await this.writes;
    if (this.lifecycle !== lifecycle) return;
    const restored = await this.restoreHistory();
    if (restored && this.running && lifecycle === this.lifecycle && failures === this.historyFailures) {
      this.update({ historyError: false });
    }
  }
  async send(draft: LoungeDraft): Promise<void> {
    if (draft.to && !this.state.directAvailable) return Promise.reject(new Error('client.lounge.directUnavailable'));
    if (this.state.policy.mutedUntil && Date.parse(this.state.policy.mutedUntil) > Date.now()) {
      return Promise.reject(new Error('client.lounge.muted'));
    }
    const lifecycle = this.lifecycle;
    if (!draft.to) return this.groupSender.send(draft, () => this.lifecycle === lifecycle);
    const existing = draft.attachments?.length ?? 0;
    const input = draft;
    draft = this.attachments.prepare(input);
    const created = draft.attachments?.slice(existing) ?? [];
    try {
      const id = this.runtime.randomId();
      const preview = draft.attachments?.length
        ? await this.attachments.publishImages(input, draft, id, created) : undefined;
      if (lifecycle !== this.lifecycle) throw new Error('client.lounge.sendFailed');
      const recipient = this.state.contacts.find(contact => contact.user.id === draft.to)?.user;
      if (!recipient) throw new Error('client.lounge.directUnavailable');
      await this.delivery.send(draft, id, recipient, preview);
    } catch (error) {
      this.attachments.discardUnpublished(created);
      throw error;
    }
  }
  async setAvatar(avatar: string): Promise<void> {
    if (!this.state.user || !this.profiles.available) throw new Error('client.lounge.avatarSaveFailed');
    if (avatar && !avatarData(avatar)) throw new Error('client.lounge.imageFailed');
    try { await this.submit({ type: 'avatar', avatar }); }
    catch { throw new Error('client.lounge.avatarSaveFailed'); }
  }
  setName(options: { kind: 'nickname' | 'remark'; userId: string; value: string }) {
    return this.profiles.names.save(options, frame => this.submit(frame));
  }
  private receiveProfiles(input: unknown, names = false) {
    if (!(names ? this.profiles.names.receive(input as Record<string, unknown>) : this.profiles.receive(input))) return;
    this.recent = this.recent.map(this.profiles.message);
    const previous = this.state.contacts;
    this.update({ historyRevision: this.state.historyRevision + 1 });
    this.state.contacts.forEach((contact, index) => {
      if (contact.user !== previous[index]?.user) this.persistContact(contact);
    });
  }
  moderate(userId: string, minutes: number): Promise<void> {
    return this.submit({ type: 'moderate', userId, minutes });
  }
  selectConversation(user?: LoungeSnapshot['user'], options?: { deferRead?: boolean }) {
    if (options?.deferRead) this.viewing = false;
    const conversation = user?.id ?? '';
    if (user && user.id !== this.state.user?.id) this.contactSync.remember({ user, direct: true });
    if (conversation === this.state.conversation) return;
    this.update({ conversation, messages: this.recent.filter(message => (message.conversation ?? '') === conversation) });
    this.markRead(); this.syncWatch(); void this.restoreHistory();
  }
  block(userId: string, blocked: boolean) { return this.submit({ type: 'block', userId, blocked }); }
  async setNotificationsMuted(conversation: string, muted: boolean) {
    if (!this.state.notificationSettingsAvailable) throw new Error('client.lounge.notificationSaveFailed');
    try { await this.submit({ type: 'notification-setting', conversation, muted }); }
    catch { throw new Error('client.lounge.notificationSaveFailed'); }
  }
  setPinned(userId: string, pinned: boolean) {
    const contact = this.state.contacts.find(value => value.direct && value.user.id === userId);
    if (!contact || contact.pinned === pinned) return;
    this.contactSync.remember({ ...contact, pinned });
  }
  async deleteContact(userId: string) {
    const store = this.session?.history;
    if (!userId || userId === this.state.user?.id || store && !store.deleteBefore) {
      throw new Error('client.lounge.deleteFailed');
    }
    const lastMessageAt = this.state.contacts.find(contact => contact.user.id === userId)?.lastMessageAt ?? 0;
    const deletedAt = Math.max(Date.now(), this.deletions.time(userId) + 1, lastMessageAt);
    await this.applyDeletions({ [userId]: deletedAt });
  }
  private isCurrentMessage(message: LoungeMessage) {
    return this.deletions.accepts(message) && this.historyRemovals.accepts(message)
      && isCurrentDirect(message, peer => this.directState.generation(peer));
  }
  retainsHistory = (message: LoungeMessage) => this.isCurrentMessage(message);
  clearHistory(conversation = this.state.conversation) {
    return clearConversationHistory(this.historyRemovalHost(), conversation);
  }
  deleteHistory(options: { conversation: string; keys: string[] }) {
    return deleteHistoryMessages(this.historyRemovalHost(), options);
  }
  private historyRemovalHost() {
    return { removals: this.historyRemovals, search: (query: HistoryQuery) => this.searchHistory(query),
      find: (key: string) => this.findMessage(key),
      failedGroupPositions: () => this.groupHistory?.failedPositions() ?? [] };
  }
  private historyRemoved(entries: Record<string, number>) {
    this.groupHistory?.discardRemoved(this.retainsHistory);
    const result = historyRemovalSnapshot({ state: this.state, recent: this.recent,
      accepts: this.retainsHistory, entries, removedUnread: this.unreadDirect?.removeHistory(entries) });
    this.recent = result.recent;
    this.historyEpoch++;
    this.update(result.change);
    this.deviceSync.deleted();
  }
  private applyDeletions(entries: Record<string, number>) {
    const lifecycle = this.lifecycle;
    const operation = this.deletionWrites.then(async () => {
      let changed = false;
      for (const [peer, time] of Object.entries(entries)) {
        if (lifecycle !== this.lifecycle) return;
        if (time <= this.deletions.time(peer)) continue;
        await this.removeBefore(peer, time, lifecycle);
        changed = true;
      }
      if (changed) this.deviceSync.deleted();
    });
    this.deletionWrites = operation.catch(() => { /* Each caller receives the failure; allow a later retry. */ });
    return operation;
  }
  private async removeBefore(userId: string, deletedAt: number, lifecycle: number) {
    await this.delivery.remove(userId, async () => {
      await this.writes;
      if (lifecycle !== this.lifecycle) throw new Error('client.lounge.deleteFailed');
      await this.session?.history?.deleteBefore?.(userId, deletedAt);
      if (lifecycle !== this.lifecycle) return;
      this.deletions.remember(userId, deletedAt);
      this.unreadDirect?.readConversation(userId, deletedAt);
      this.attachments.removeBefore(userId, deletedAt);
      this.historyEpoch++;
      const removed = removedConversation({ state: this.state, peer: userId, deletedAt, recent: this.recent });
      this.recent = removed.recent;
      this.update({ ...removed.snapshot, deletedConversations: this.deletions.snapshot() }); this.syncWatch();
      if (!this.state.conversation) void this.restoreHistory();
    });
  }
  retryContacts() { this.contactSync.retry(); }
  private persistContact(stored: LoungeContact) {
    const store = this.session?.history;
    if (store?.saveContact) this.queueWrite(() => store.saveContact!(stored));
  }
  private async restoreContacts() {
    if (!this.session?.history?.contacts) return;
    const lifecycle = this.lifecycle;
    const epoch = this.historyEpoch;
    try {
      const stored = await this.session.history.contacts();
      if (!this.running || lifecycle !== this.lifecycle || epoch !== this.historyEpoch) return;
      const contacts = this.state.contacts.reduce(mergeContact, stored)
        .filter(contact => contact.user.id !== this.state.user?.id && contact.user.account !== this.session?.account);
      this.update({ contacts }); this.syncWatch();
    } catch { if (this.running && lifecycle === this.lifecycle) this.update({ historyError: true }); }
  }
  private syncWatch() {
    if (this.state.status !== 'connected' || !this.socket) return;
    try { this.profiles.watch(this.socket, this.state); }
    catch { this.disconnect(); this.schedule(); return; }
    if (!this.state.directAvailable) return;
    const ids = this.state.contacts.filter(contact => contact.direct).map(contact => contact.user.id);
    const watch = [...new Set([this.state.conversation, ...this.delivery.peers(), ...ids.reverse()].filter(Boolean))]
      .slice(0, 200);
    const serialized = JSON.stringify(watch);
    if (serialized === this.watched) return;
    try { this.socket.send(JSON.stringify({ type: 'watch', watch })); this.watched = serialized; }
    catch { this.disconnect(); this.schedule(); }
  }
  private receivePolicy(input: unknown) {
    if (!input || typeof input !== 'object') return;
    const value = input as Record<string, unknown>;
    if (typeof value.moderator !== 'boolean' || value.mutedUntil !== null &&
      (typeof value.mutedUntil !== 'string' || !Number.isFinite(Date.parse(value.mutedUntil)))) return;
    this.update({ policy: { moderator: value.moderator, mutedUntil: value.mutedUntil as string | null },
      user: this.state.user ? { ...this.state.user, moderator: value.moderator } : undefined,
      onlineCount: value.moderator ? this.state.onlineCount : undefined });
  }
  private submit(frame: Record<string, unknown>, draft?: LoungeDraft, id = this.runtime.randomId()): Promise<void> {
    const socket = this.socket;
    if (this.state.status !== 'connected' || !socket) return Promise.reject(new Error('client.lounge.sendFailed'));
    return this.submissions.send({ socket, id, frame,
      group: draft && this.state.user ? { draft, sender: this.state.user } : undefined });
  }
}
