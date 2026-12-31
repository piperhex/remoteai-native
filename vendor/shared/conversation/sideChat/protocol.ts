import type { AccessMode, ApprovalReply, GuiEvent, ListResponse, Model, Turn } from '../types';
import type { DictationClient } from '../../chat/dictation/client';
import type { ModelSelection } from '../modelSelection';
import type { ConnectionMode } from '../../remote-chat/protocol';
import type { ImagePreviewOptions } from '../../remote-chat/client/useChatImage';

export type SideChatAction =
  | { action: 'list'; cursor?: string }
  | { action: 'create'; model?: string; cwd?: string; localTools?: boolean; access?: AccessMode }
  | { action: 'read'; sideId: string; cursor?: string }
  | { action: 'send'; sideId: string; text: string; model?: string; effort?: string; images?: string[];
      localTools?: boolean; access?: AccessMode; transferMode?: 'direct' | 'relay' }
  | { action: 'respond'; sideId: string; requestId: ApprovalReply['id']; decision: NonNullable<ApprovalReply['decision']> }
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
  settings: ModelSelection & { access?: AccessMode };
  /** Omit access on older hosts and on projects that cannot run local tools. */
  accessSupported?: boolean;
  dictation?: DictationClient;
  models?: Model[];
  refreshModels?: () => Promise<void>;
  mode?: ConnectionMode;
  /** Older hosts would silently discard images and reject a model different from the parent. */
  enhanced?: boolean;
  loadImage?: ImagePreviewOptions['load'];
  cwd?: string;
}

export interface SideChatEntry { id: string; name?: string | null; updatedAt: number }
export type SideChatList = { supported: false } | ({ supported: true } & ListResponse<SideChatEntry>);
export type CreatedSideChat = { supported: false } | { supported: true; id: string };
export interface SideChatPage {
  thread: { id: string; turns: Turn[] };
  nextCursor: string | null;
  approvals?: GuiEvent[];
}
export const SIDE_CHAT_EVENT = 'thread/sideChat';
