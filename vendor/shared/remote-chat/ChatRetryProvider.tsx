import type { ReactNode } from 'react';
import { TurnRetryProvider, type TurnRetrySubmission } from '../chat/TurnRetryContext';
import { retryableTurnTarget, sameRetryTarget, type TurnRetryTarget } from '../chat/turnRetry';
import { CONTINUE_MESSAGE } from './composerAction';
import type { ChatController } from './client/controller';
import type { ChatState } from './client/types';

export function chatRetryState(state: ChatState) {
  const threadId = state.selected?.id;
  return {
    target: retryableTurnTarget(threadId, state.selected?.turns),
    releasedQueueItemIds: state.queue.cancelledIds ?? [],
    disabled: !state.ready || state.sending || state.settingsBusy || state.selectedArchived
      || state.queueBusy || Boolean(state.workspaceBusy || state.threadActionBusy || state.desktopOnly)
      || Boolean(threadId && (state.compacting === threadId || state.queue.threads[threadId]?.length)),
  };
}

type RetryController = Pick<ChatController, 'snapshot' | 'send'> & Partial<Pick<ChatController, 'retryCapacity' | 'retryStream'>>;

export async function retryChat(controller: RetryController,
  target: TurnRetryTarget, cancel = false): Promise<TurnRetrySubmission> {
  const state = controller.snapshot();
  const current = chatRetryState(state);
  if (current.disabled || !sameRetryTarget(current.target, target)) return false;
  if (cancel && !(target.errorId && target.retryAtMs)) return false;
  if (target.errorId) {
    const { threadId, turnId, errorId } = target;
    if (cancel) return controller.retryStream?.(threadId, turnId, errorId, true) ?? false;
    return controller.retryStream?.(threadId, turnId, errorId) ?? false;
  }
  if (target.retryAtMs !== undefined) {
    return controller.retryCapacity?.(target.threadId, target.turnId, target.retryAtMs) ?? false;
  }
  let queueItemId: string | undefined;
  const sent = await controller.send({ text: CONTINUE_MESSAGE, access: state.settings.access },
    id => { queueItemId = id; });
  return sent && queueItemId ? { queueItemId } : sent;
}

/** Native, web and the desktop remote workspace share the same retry guards. */
export function ChatRetryProvider({ controller, state, children }: {
  controller: ChatController; state: ChatState; children: ReactNode;
}) {
  return <TurnRetryProvider {...chatRetryState(state)}
    onRetry={(target, cancel) => retryChat(controller, target, cancel)}>
    {children}
  </TurnRetryProvider>;
}
