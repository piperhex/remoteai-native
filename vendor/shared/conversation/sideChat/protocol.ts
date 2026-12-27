import type { GuiEvent, ListResponse, Turn } from '../types';

export type SideChatAction =
  | { action: 'list'; cursor?: string }
  | { action: 'create'; model?: string; cwd?: string }
  | { action: 'read'; sideId: string; cursor?: string }
  | { action: 'send'; sideId: string; text: string; model?: string; effort?: string }
  | { action: 'interrupt'; sideId: string; turnId: string };

export type SideChatRequest = { operation: 'sideChat'; threadId: string } & SideChatAction;

export interface SideChatClient {
  request: <T>(request: SideChatRequest) => Promise<T>;
  subscribe: (listener: (event: GuiEvent) => void) => (() => void) | Promise<() => void>;
}

export interface SideChatOptions {
  client: SideChatClient;
  parentId?: string | null;
  connected: boolean;
  settings: { model: string; effort: string };
  cwd?: string;
}

export interface SideChatEntry { id: string; name?: string | null; updatedAt: number }
export type SideChatList = { supported: false } | ({ supported: true } & ListResponse<SideChatEntry>);
export type CreatedSideChat = { supported: false } | { supported: true; id: string };
export interface SideChatPage { thread: { id: string; turns: Turn[] }; nextCursor: string | null }
export const SIDE_CHAT_EVENT = 'thread/sideChat';
