export interface ManagedBrowserTab {
  id: string; threadId: string; url: string; title: string; loading?: boolean; icons?: string[];
  destination?: 'agentHub' | 'standalone';
}
export type ReferenceMessage = { type: 'register'; key: string; draft: boolean } | { type: 'release'; key: string }
  | { type: 'take'; key: string; operation: string }
  | { type: 'reply'; key: string; operation: string; result?: unknown; error?: string };
export interface BrowserAgentCatalog { selected: string; profiles: { id: string; name: string }[]; offline: boolean }
export type BrowserCommand = { action: 'reference'; request: ReferenceMessage }
  | { action: 'userAgents'; selected?: string; cached?: boolean }
  | { action: 'extensions'; request: import('./extensions/model').ExtensionRequest }
  | { action: 'list' | 'selectedText' | 'snapshot' | 'screenshot' | 'back' | 'forward' | 'reload' | 'stop' | 'close' }
  | { action: 'navigate'; url: string }
  | { action: 'open'; url: string; requestId: string; destination?: 'agentHub' | 'standalone' }
  | { action: 'click'; reference: string }
  | { action: 'type'; reference: string; text: string }
  | { action: 'select'; reference: string; value: string }
  | { action: 'scroll'; x: number; y: number }
  | { action: 'key'; key: string };
export interface BrowserRequest { threadId: string; tabId?: string; command: BrowserCommand }
export interface BrowserReply {
  userAgents?: BrowserAgentCatalog;
  command?: BrowserCommand;
  panelActivity?: boolean;
  popupSize?: { width: number; height: number } | null;
  preferences?: import('./extensions/model').AssistantPreferences;
  transfer?: { token: string; size?: number; data?: string };
  supported?: boolean; entries?: import('./extensions/model').BrowserExtension[];
  candidates?: import('./extensions/model').ChromeExtension[];
  tabs?: ManagedBrowserTab[]; tab?: ManagedBrowserTab;
  result?: { selectedText?: string; url?: string; title?: string; loading?: boolean; icons?: string[];
    image?: { mimeType: string; data: string };
    viewport?: { width: number; height: number };
    elements?: { reference: string; role: string; name: string; disabled?: boolean;
      bounds?: { x: number; y: number; width: number; height: number } }[] };
}
export interface BrowserClient {
  watch?: import('../remote-chat/toolUpdates').WatchGuiTool;
  native: boolean;
  browseFiles?: (directory: string, includeFiles?: boolean) =>
    Promise<import('../remote-chat/projectDirectories').ProjectDirectoriesResponse>;
  request: (request: BrowserRequest) => Promise<BrowserReply>;
  subscribe: (callback: (event: BrowserEvent) => void) => Promise<() => void>;
}
export type BrowserEvent = { type: 'referenceAction'; tabId: string; operation: string }
  | { type: 'profileChanged' }
  | { type: 'opened'; tab: ManagedBrowserTab }
  | { type: 'extensionOptions'; session: string; extension: string; url: string }
  | { type: 'extensionOptionsLocation'; session: string; url: string; title?: string }
  | { type: 'extensionOptionsLink'; session: string; url: string }
  | { type: 'extensionPopupClosed'; session: string }
  | { type: 'title'; threadId: string; tabId: string; url: string; title: string }
  | { type: 'loading'; threadId: string; tabId: string; loading: boolean }
  | { type: 'closed'; threadId: string; tabId: string };
export function browserEvent(event: { method: string; params: object }): BrowserEvent | undefined {
  if (event.method === 'browser/profileChanged') return { type: 'profileChanged' };
  if (event.method === 'browser/referenceAction') {
    const { tabId, operation } = event.params as Record<string, unknown>;
    if (typeof tabId === 'string' && typeof operation === 'string') return { type: 'referenceAction', tabId, operation };
    return;
  }
  if (event.method === 'browser/extensionPopupClosed') {
    const { session } = event.params as Record<string, unknown>;
    return typeof session === 'string' ? { type: 'extensionPopupClosed', session } : undefined;
  }
  if (event.method === 'browser/extensionOptions' || event.method === 'browser/extensionOptionsLocation'
    || event.method === 'browser/extensionOptionsLink') {
    const { session, extension, url, title } = event.params as Record<string, unknown>;
    if (typeof session !== 'string' || typeof url !== 'string') return;
    if (event.method === 'browser/extensionOptionsLink') return { type: 'extensionOptionsLink', session, url };
    if (event.method === 'browser/extensionOptionsLocation') return {
      type: 'extensionOptionsLocation', session, url, title: typeof title === 'string' ? title : undefined,
    };
    if (typeof extension === 'string') return { type: 'extensionOptions', session, extension, url };
    return;
  }
  if (event.method === 'browser/title') {
    const p = event.params as { threadId?: unknown; tabId?: unknown; url?: unknown; title?: unknown };
    if (typeof p.threadId === 'string' && typeof p.tabId === 'string'
      && typeof p.url === 'string' && typeof p.title === 'string') {
      return { type: 'title', threadId: p.threadId, tabId: p.tabId, url: p.url, title: p.title };
    }
    return;
  }
  if (event.method === 'browser/loading') {
    const params = event.params as { threadId?: unknown; tabId?: unknown; loading?: unknown };
    if (typeof params.threadId === 'string' && typeof params.tabId === 'string' && typeof params.loading === 'boolean') {
      return { type: 'loading', threadId: params.threadId, tabId: params.tabId, loading: params.loading };
    }
    return;
  }
  if (event.method === 'browser/closed') {
    const params = event.params as { threadId?: unknown; tabId?: unknown };
    if (typeof params.threadId === 'string' && typeof params.tabId === 'string') {
      return { type: 'closed', threadId: params.threadId, tabId: params.tabId };
    }
    return;
  }
  if (event.method !== 'browser/opened') return;
  const value = (event.params as { tab?: Partial<ManagedBrowserTab> }).tab;
  if (!value || ![value.id, value.threadId, value.url, value.title].every(item => typeof item === 'string')) return;
  return { type: 'opened', tab: value as ManagedBrowserTab };
}
