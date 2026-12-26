import type { Turn } from '../conversation/types';
import { isRequestErrorVisible, visibleTurnRequestErrors } from '../conversation/turnRequestErrors';

export interface TurnRetryTarget { threadId: string; turnId: string; retryAtMs?: number; errorId?: string }

/** Only the latest terminal error can continue the current conversation. */
export function failedTurnTarget(threadId: string | undefined, turns: Turn[] = []): TurnRetryTarget | null {
  const turn = turns.at(-1);
  if (!threadId || !turn || turns.some(entry => entry.status === 'inProgress')) return null;
  if (turn.status !== 'failed' && !(turn.status === 'interrupted' && turn.error)) return null;
  if (turn.status === 'failed' && turn.connectionRetry) {
    const { errorId, retryAtMs } = turn.connectionRetry;
    return { threadId, turnId: turn.id, errorId, retryAtMs };
  }
  return { threadId, turnId: turn.id };
}

export function sameRetryTarget(left: TurnRetryTarget | null, right: TurnRetryTarget): boolean {
  return left?.threadId === right.threadId && left.turnId === right.turnId && left.retryAtMs === right.retryAtMs
    && left.errorId === right.errorId;
}

export function retryableTurnTarget(threadId: string | undefined, turns: Turn[] = []): TurnRetryTarget | null {
  const turn = turns.at(-1);
  if (!threadId || turn?.status !== 'inProgress') return failedTurnTarget(threadId, turns);
  if (!turn.requestErrors?.length && !turn.retryError) return null;
  const record = visibleTurnRequestErrors(turn).at(-1);
  const retryAtMs = record?.error?.retryAtMs;
  if (!record?.willRetry || !isRequestErrorVisible(turn, record) || (retryAtMs && retryAtMs <= Date.now())) return null;
  if (record.error?.eventId) return { threadId, turnId: turn.id, errorId: record.error.eventId };
  return retryAtMs ? { threadId, turnId: turn.id, retryAtMs } : null;
}
