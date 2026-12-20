import { invoke, isHostedWebApp } from "../platform/localBackend";
import { subscribeGuiEvent } from "./webEvents";
import { viewedThreadIds } from './viewedThreads';
import type { ApprovalReply, GuiEvent, Request } from "./types";
import { validateUploadedFiles } from "../remote-chat/composerAttachments";
import { chatMessageCharLimit } from "../remote-chat/framing";
import { hasDirectChatInput } from "../remote-chat/uploadMode";
import { pagedReviewEvent } from './savedReview';
import { phoneThreads } from './phoneThreads';

export const guiApi = {
  connect: (options?: { reuseExisting: boolean }) => options
    ? invoke<GuiEvent[]>("codex_gui_connect", options) : invoke<GuiEvent[]>("codex_gui_connect"),
  async request<T>(request: Request) {
    const phone = request.operation === 'start' ? request.phone
      : request.operation === 'fork' ? phoneThreads.get(request.threadId) : undefined;
    if (request.operation === 'start' && phone !== undefined) {
      const { phone: _phone, ...start } = request;
      request = start;
    }
    request = phoneThreads.prepare(request);
    if ((request.operation === 'read' || request.operation === 'resume') && request.pagedTurnReviews === undefined) {
      request = { ...request, pagedTurnReviews: true };
    }
    if (request.operation === 'resume' && !viewedThreadIds().includes(request.threadId)) {
      request = { ...request, summaryOnly: true };
    }
    if (request.operation === 'send' || request.operation === 'steer') {
      validateUploadedFiles(request.attachments ?? [], request.transferMode ?? 'relay');
    } else if (request.operation === 'sendBatch') {
      validateUploadedFiles(request.messages.filter((message) => message.transferMode !== 'direct')
        .flatMap((message) => message.attachments ?? []), 'relay');
    }
    if (isHostedWebApp && new TextEncoder().encode(JSON.stringify({ command: "codex_gui_request", args: { request } }))
      .length > chatMessageCharLimit(hasDirectChatInput(request) ? 'direct' : 'relay')) {
      throw new Error("消息太大，请减少图片或缩小图片后再发送。");
    }
    const run = async () => (await invoke<{ data: T }>("codex_gui_request", { request })).data;
    return phone !== undefined ? phoneThreads.create(phone, run) : run();
  },
  respond: (reply: ApprovalReply) => invoke<void>("codex_gui_respond", { reply }),
  subscribe: (callback: (event: GuiEvent) => void, transport = false) =>
    subscribeGuiEvent<GuiEvent>(transport ? "codex-gui-transport-event" : "codex-gui-event",
      event => phoneThreads.announce(transport ? event : pagedReviewEvent(event), callback)),
};
