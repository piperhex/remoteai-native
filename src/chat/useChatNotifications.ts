import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { draftProject, type WebhookDraft } from '../../vendor/shared/webhooks/reference';
import { Toast } from '../components/AppToast';
import type { AuthSession } from '../types';
import type { ChatController } from './controller';
import { notifyChatActivity } from './chatNotifications';
import { chatAccountKey, completedChatTarget, notificationId, type ChatNavigationTarget } from './notificationTarget';
import { attentionChatTarget } from './notificationTarget';

export function useChatCompletionNotifications(controller: ChatController, session: AuthSession, deviceId: string) {
  const account = chatAccountKey(session);
  useEffect(() => controller.subscribeEvents((event) => {
    const attention = attentionChatTarget(event, { account, deviceId });
    const target = attention ?? completedChatTarget(event, { account, deviceId });
    if (!target) return;
    const state = controller.snapshot();
    const thread = state.selected?.id === target.threadId
      ? state.selected : state.threads.find((entry) => entry.id === target.threadId);
    const title = state.sidebar.threads[target.threadId]?.title || thread?.name || t("client.mobile.tapToOpenConversation");
    const kind = attention ? 'attention' : event.params.turn?.status === 'failed' ? 'failed' : 'completed';
    void notifyChatActivity(target, title, kind).catch(() => Toast.fail(t("client.mobile.couldNotShowTheNotificationCheckTheChat")));
  }), [controller, account, deviceId]);
}

export function useOpenChatNotification({ controller, target, ready, sending, handled }: {
  controller: ChatController; target: ChatNavigationTarget | null; ready: boolean; sending: boolean;
  handled: (id: string) => void;
}) {
  const opening = useRef<string | null>(null);
  const [draft, setDraft] = useState<WebhookDraft>();
  useEffect(() => {
    if (!target || !ready || sending) return;
    const id = notificationId(target);
    if (opening.current === id) return;
    opening.current = id;
    const incoming = target.kind === 'webhook' ? target.draft : undefined;
    setDraft(incoming);
    if (incoming && !target.threadId) {
      controller.back(draftProject(incoming.cwd));
      handled(id);
      opening.current = null;
      return;
    }
    let cancelled = false;
    const known = controller.snapshot().threads.find((thread) => thread.id === target.threadId);
    // A notification can reference a chat outside the first page of the sidebar.
    const thread = known ?? { id: target.threadId, preview: '', cwd: '', updatedAt: 0 };
    void controller.select(thread).then(() => {
      if (!cancelled && controller.snapshot().ready) handled(id);
    }).finally(() => { if (opening.current === id) opening.current = null; });
    return () => { cancelled = true; opening.current = null; };
  }, [controller, target, ready, sending, handled]);
  return draft;
}
