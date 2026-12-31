import { imageInputUnavailable, modelUnavailableForAccount, proxyRequestInterrupted,
  type RequestError } from "./requestError";
import type { Item, Turn } from "./types";
import { hasVisibleProcessContent } from '../chat/processContent';

export interface TurnRequestError {
  id: string;
  afterItemId: string | null;
  itemCount: number;
  error?: RequestError;
  willRetry: boolean;
  anchorOutputLength?: number;
  recovered?: boolean;
}

function streamedOutputLength(item?: Item) {
  if (!item || item.type === 'userMessage' || item.type === 'modelChange') return;
  if (item.type === 'reasoning') {
    return [...(item.summary ?? []), ...(item.content ?? [])].reduce<number>((length, part) =>
      length + (typeof part === 'string' ? part.trimEnd().length : 0), 0);
  }
  if (item.type === 'agentMessage' || item.type === 'plan') return item.text?.trimEnd().length ?? 0;
  if (item.type === 'commandExecution' || item.type === 'fileChange') {
    return item.aggregatedOutput?.trimEnd().length ?? 0;
  }
}

function errorAtEnd(turn: Turn, error: RequestError | undefined, willRetry: boolean): TurnRequestError {
  let itemCount = turn.items.length;
  while (itemCount && !hasVisibleProcessContent(turn.items[itemCount - 1])) itemCount--;
  const anchor = turn.items[itemCount - 1];
  const length = streamedOutputLength(anchor);
  const records = turn.requestErrors ?? [];
  const lastIndex = Number(records.at(-1)?.id.split(':').at(-1));
  const index = Number.isSafeInteger(lastIndex) ? Math.max(records.length, lastIndex + 1) : records.length;
  return { id: (willRetry || !records.some(record => record.id === error?.eventId) ? error?.eventId : undefined) ?? `${turn.id}:error:${index}`,
    afterItemId: anchor?.id ?? null, itemCount, error, willRetry,
    ...(length !== undefined && { anchorOutputLength: length }) };
}

/** Anchor notices when the event arrives, before subsequent items can extend the turn. */
export function recordRequestError(turn: Turn, error: RequestError, willRetry: boolean): Turn {
  const records = turn.requestErrors ?? [];
  if (error.eventId && records.some(record => record.id === error.eventId)) return turn;
  const next = errorAtEnd(turn, error, willRetry);
  const requestErrors = [...records, next];
  return { ...turn, requestErrors, ...(willRetry ? { retryError: error, error: null } : { error }) };
}

/** A history read and live delivery may each contain events the other has not seen yet. */
export function mergeErrorHistory(preferred?: TurnRequestError[], other?: TurnRequestError[]) {
  if (!other?.length || preferred === other) return preferred;
  if (!preferred?.length) return other;
  const ids = new Set(preferred.map(record => record.id));
  const missing = other.filter(record => record.error?.eventId && !ids.has(record.id));
  if (!missing.length) return preferred;
  return [...preferred, ...missing].sort((a, b) => (a.error?.occurredAtMs ?? 0) - (b.error?.occurredAtMs ?? 0));
}

function restoredRecords(turn: Turn, previous?: Turn) {
  const records = mergeErrorHistory(turn.requestErrors, previous?.requestErrors);
  if (turn.error) return records;
  const last = records?.at(-1);
  // Older hosts cached only retryError or the anchor ID. Capture its position before the next chunk is applied.
  if (!last && turn.retryError) {
    const anchor = previous?.retryError?.message === turn.retryError.message ? previous : turn;
    return [errorAtEnd(anchor ?? turn, turn.retryError, true)];
  }
  if (!records || !last?.willRetry || last.recovered || last.anchorOutputLength !== undefined) return records;
  const items = previous?.requestErrors?.at(-1)?.id === last.id ? previous.items : turn.items;
  const length = streamedOutputLength(items.find(item => item.id === last.afterItemId));
  return length === undefined ? records : [...records.slice(0, -1), { ...last, anchorOutputLength: length }];
}

/** History and completion notifications may carry a final error without an error event. */
export function restoreRequestErrors(turn: Turn, previous?: Turn): Turn {
  const restored = { ...turn, requestErrors: restoredRecords(turn, previous) };
  const last = restored.requestErrors?.at(-1);
  if (turn.error && (last?.willRetry !== false || last.error?.message !== turn.error.message
    || last.error?.additionalDetails !== turn.error.additionalDetails)) {
    return recordRequestError(restored, turn.error, false);
  }
  if (turn.status === "failed" && last?.willRetry !== false) {
    const error = turn.retryError ?? last?.error;
    return { ...restored, requestErrors: [...(restored.requestErrors ?? []), errorAtEnd(restored, error, false)] };
  }
  return restored;
}

/** IDs survive history updates; the count also covers replaced local message echoes. */
export function requestErrorPosition(turn: Turn, record: TurnRequestError): number {
  if (record.afterItemId === null) return 0;
  const index = turn.items.findIndex((item) => item.id === record.afterItemId);
  return index < 0 ? Math.min(record.itemCount, turn.items.length) : index + 1;
}

export function turnRequestErrors(turn: Turn): TurnRequestError[] {
  if (turn.requestErrors?.length) return turn.requestErrors;
  const error = turn.error ?? turn.retryError;
  return error || turn.status === "failed"
    ? [errorAtEnd(turn, error, !turn.error && turn.status !== "failed")] : [];
}

/** Used for live controls, independently of the historical row. */
export function isRequestErrorVisible(turn: Turn, record: TurnRequestError): boolean {
  if (turn.status === "completed") return false;
  if (!record.willRetry) return true;
  if (turn.status !== "inProgress" || record.recovered) return false;
  const latest = turn.requestErrors?.at(-1);
  if (latest && latest.id !== record.id) return false;
  // An outstanding command can finish while Codex is sleeping. New model output still proves recovery.
  const waiting = (record.error?.retryAtMs ?? 0) > Date.now();
  const provesRecovery = (item: Item) => !waiting || ['agentMessage', 'reasoning', 'plan'].includes(item.type);
  // Empty reasoning/message placeholders do not mean a request has recovered.
  const position = requestErrorPosition(turn, record);
  const anchor = turn.items[position - 1];
  if (record.anchorOutputLength !== undefined && anchor?.id === record.afterItemId && provesRecovery(anchor)
    && (streamedOutputLength(anchor) ?? 0) > record.anchorOutputLength) return false;
  return !turn.items.slice(position)
    .some(item => item.type !== "userMessage" && item.type !== "modelChange"
      && provesRecovery(item) && hasVisibleProcessContent(item));
}

/** A partial history window may omit the activity that proved the last retry recovered. */
export function preserveRetryRecovery(turn: Turn): Turn {
  const records = turn.requestErrors;
  const last = records?.at(-1);
  if (turn.status !== 'inProgress' || !records || !last?.willRetry || last.recovered
    || isRequestErrorVisible(turn, last)) return turn;
  return { ...turn, requestErrors: [...records.slice(0, -1), { ...last, recovered: true }] };
}

export function errorTime(record: TurnRequestError) {
  const time = record.error?.occurredAtMs ?? record.error?.retryAtMs;
  return time ? new Date(time).toLocaleTimeString(undefined, { hour12: false }) : undefined;
}

export function requestErrorActions(turn: Turn, record: TurnRequestError) {
  const latest = record.id === visibleTurnRequestErrors(turn).at(-1)?.id;
  if (latest && turn.status === 'failed' && turn.connectionRetry?.errorId === record.id) {
    return { retry: false, stream: { turnId: turn.id, retryAtMs: turn.connectionRetry.retryAtMs } };
  }
  const active = latest && record.willRetry && isRequestErrorVisible(turn, record);
  const stream = active && record.error?.retryAtMs ? { turnId: turn.id, retryAtMs: record.error.retryAtMs } : undefined;
  return { retry: latest && (!record.willRetry || (active && !stream && !!record.error?.eventId)), stream };
}

export function requestErrorLabel(turn: Turn, record: TurnRequestError) {
  if (turn.status === 'failed' && turn.connectionRetry?.errorId === record.id) {
    return 'client.chat.connectionInterruptedCodexIsRetrying';
  }
  if (proxyRequestInterrupted(record.error)) return 'client.proxyWebSocket.interrupted';
  if (modelUnavailableForAccount(record.error)) {
    return 'client.composer.thisModelIsNoLongerAvailablePleaseChooseAnother';
  }
  if (imageInputUnavailable(record.error)) return 'client.imageGeneration.inputUnavailable';
  if (!record.willRetry) return 'client.chat.thisReplyStoppedBecauseOfAProblem';
  if (isRequestErrorVisible(turn, record)) return 'client.chat.connectionInterruptedCodexIsRetrying';
  const latest = !turn.requestErrors?.length || turn.requestErrors.at(-1)?.id === record.id;
  if (turn.status === 'completed' || record.recovered || (turn.status === 'inProgress' && latest)) {
    return 'client.chat.theConnectionWasInterruptedAndHasRecovered';
  }
  return 'client.chat.theConnectionWasInterruptedDuringThisReply';
}

export function timelineRequestErrors(turn: Turn): TurnRequestError[] {
  // A page boundary is not the end of a failed turn. Keep only actual notices anchored on this page.
  if (turn.historyEndsMidTurn) {
    return (turn.requestErrors ?? []).filter(record => record.afterItemId === null
      ? !turn.historyStartsMidTurn : turn.items.some(item => item.id === record.afterItemId));
  }
  return turnRequestErrors(restoreRequestErrors(turn));
}

export function isFailedActivity(item: Item) {
  return item.status === 'failed' || Boolean(item.error || item.failure) || item.success === false
    || (item.type === 'commandExecution' && typeof item.exitCode === 'number' && item.exitCode !== 0);
}

export function visibleTurnRequestErrors(turn: Turn): TurnRequestError[] {
  return timelineRequestErrors(turn).filter(record => isRequestErrorVisible(turn, record));
}
