import type { Item, Thread, Turn } from './types';
import { restoreTurnTiming } from '../../conversation/turnTiming';
import { reconcileAcknowledgedItems } from '../../chat/acknowledgedMessages';
import { mergeItemOrder } from '../../chat/itemOrder';
import { orderedHistoryTurns } from '../../chat/turnOrder';
import { reconcileProcessHistory } from './processHistory';
import { mergeItemLifecycle } from '../../conversation/itemStatus';
import { mergeErrorHistory, preserveRetryRecovery } from '../../conversation/turnRequestErrors';

interface HistoryMergeOptions {
  authoritative?: boolean;
  /** The host keeps notified items that app-server has not persisted to its snapshot yet. */
  retainCached?: boolean;
  /** A lifecycle-only resume contains only the most recent turn at the time of the request. */
  latestOnly?: boolean;
}

function extendsStreamedParts(read: Item['content'], live: Item['content']) {
  return Boolean(read?.length && (!live || live.every((part, index) => {
    const next = read[index];
    return typeof part === 'string' && typeof next === 'string' && next.startsWith(part);
  })));
}

function mergeItem(snapshot: Item, live: Item, before?: Item): Item {
  // A fresh full record supersedes the body placeholder cached by an older host.
  if (snapshot.type === 'userMessage' && live.deferredBody && !snapshot.deferredBody && snapshot.content) return snapshot;
  const merged = mergeItemLifecycle(snapshot, live);
  for (const field of ['text', 'aggregatedOutput'] as const) {
    const readValue = snapshot[field];
    const liveValue = live[field];
    const includesUnloadedTail = !before && liveValue && readValue?.includes(liveValue);
    if (readValue && (!liveValue || readValue.startsWith(liveValue) || includesUnloadedTail)) merged[field] = readValue;
  }
  if (snapshot.type === 'reasoning') {
    if (extendsStreamedParts(snapshot.summary, live.summary)) merged.summary = snapshot.summary;
    if (extendsStreamedParts(snapshot.content, live.content)) merged.content = snapshot.content;
  }
  if (snapshot.type === 'fileChange' && snapshot.detailsRef) {
    merged.detailsRef = snapshot.detailsRef;
    merged.changes = snapshot.changes;
  }
  return merged;
}

function historyRequestErrors(snapshot: Turn, live: Turn, receivedError: boolean) {
  const host = snapshot.requestErrors?.at(-1);
  if (!host || receivedError) return live.requestErrors ?? snapshot.requestErrors;
  const current = live.requestErrors?.at(-1);
  // An earlier read of the same retry cannot undo observed output or supersede a new error event.
  if (host.willRetry && current?.recovered && current.id === host.id && current.afterItemId === host.afterItemId
    && current.anchorOutputLength === host.anchorOutputLength) return live.requestErrors;
  return snapshot.requestErrors;
}

function mergeTurn(snapshot: Turn, live: Turn, before: Turn | undefined, options: HistoryMergeOptions): Turn {
  const receivedError = live.requestErrors !== before?.requestErrors;
  // Full reads include the host's current retry state. Lifecycle-only resumes omit it.
  const useHostRetry = !options.latestOnly && live.connectionRetry === before?.connectionRetry;
  live = preserveRetryRecovery(live);
  snapshot = preserveRetryRecovery(snapshot);
  ({ snapshot, live } = reconcileProcessHistory(snapshot, live, before));
  const original = new Map(before?.items.map((item) => [item.id, item]));
  const hasAcknowledgements = snapshot.items.some((item) => item.localEcho) || live.items.some((item) => item.localEcho);
  const snapshotItems = reconcileAcknowledgedItems(snapshot.items, live.items);
  const liveItems = reconcileAcknowledgedItems(live.items, snapshot.items);
  const items = new Map(snapshotItems.map((item) => [item.id, item]));
  for (const item of liveItems) {
    if (!options.retainCached && item === original.get(item.id)
      && (options.authoritative || (live.status !== 'inProgress' && !hasAcknowledgements))) continue;
    const existing = items.get(item.id);
    items.set(item.id, existing ? mergeItem(existing, item, original.get(item.id)) : item);
  }
  const terminal = live.status !== 'inProgress' ? live.status : snapshot.status;
  const order = mergeItemOrder(snapshotItems, liveItems.filter(item => items.has(item.id)));
  // Live events can carry an estimated start; the PC snapshot corrects it once timing is available.
  return { ...snapshot, ...live,
    ...(useHostRetry && (live.connectionRetry || snapshot.connectionRetry)
      && { connectionRetry: snapshot.connectionRetry }),
    historyStartsMidTurn: order[0] === snapshotItems[0]?.id ? snapshot.historyStartsMidTurn : live.historyStartsMidTurn,
    startedAt: snapshot.startedAt ?? live.startedAt,
    requestErrors: mergeErrorHistory(historyRequestErrors(snapshot, live, receivedError),
      receivedError ? snapshot.requestErrors : live.requestErrors),
    ...(snapshot.reviewDeferred && { reviewDeferred: snapshot.reviewDeferred, diff: snapshot.diff,
      reviewEdits: snapshot.reviewEdits }),
    status: terminal, items: order.map(id => items.get(id)!) };
}

/** A settled PC snapshot retires missing running turns, except events received during the read. */
export function discardStaleRunningTurns(snapshot: Thread, live: Thread, before: Thread): Thread {
  if (!snapshot.turns || !['idle', 'notLoaded'].includes(snapshot.status?.type ?? '')
    || snapshot.turns.some(turn => turn.status === 'inProgress')) return live;
  const retained = new Set(snapshot.turns.map(turn => turn.id));
  const original = new Map(before.turns?.map(turn => [turn.id, turn]));
  const turns = live.turns?.filter(turn => turn.status !== 'inProgress'
    || retained.has(turn.id) || turn !== original.get(turn.id));
  return { ...live, turns };
}

/** Preserve notifications received while a history snapshot was in flight. */
export function mergeHistory(snapshot: Thread, live: Thread, before: Thread,
  settings: boolean | HistoryMergeOptions = false): Thread {
  if (snapshot.id !== live.id) return snapshot;
  const options = typeof settings === 'boolean' ? { authoritative: settings } : settings;
  live = discardStaleRunningTurns(snapshot, live, before);
  const original = new Map(before.turns?.map((turn) => [turn.id, turn]));
  const turns = new Map(snapshot.turns?.map((turn) => [turn.id, turn]));
  for (const turn of live.turns ?? []) {
    const existing = turns.get(turn.id);
    if (!options.retainCached && turn === original.get(turn.id)
      && (options.authoritative || (turn.status !== 'inProgress'
      && !turn.items.some((item) => item.localEcho) && !existing?.items.some((item) => item.localEcho)))) {
      if (existing && turn.requestErrors?.length) {
        const requestErrors = mergeErrorHistory(existing.requestErrors, turn.requestErrors);
        if (requestErrors !== existing.requestErrors) turns.set(turn.id, { ...existing, requestErrors });
      }
      continue;
    }
    turns.set(turn.id, existing ? mergeTurn(existing, turn, original.get(turn.id), options) : turn);
  }
  const previous = new Map(live.turns?.map((turn) => [turn.id, turn]));
  // Notifications received during a history read take precedence, including decreases after compaction.
  const tokenUsage = live.tokenUsage !== before.tokenUsage
    ? live.tokenUsage : snapshot.tokenUsage ?? live.tokenUsage;
  const ordered = orderedHistoryTurns(snapshot.turns ?? [], live.turns ?? [], turns, options.latestOnly);
  return { ...snapshot, ...(tokenUsage ? { tokenUsage } : {}), turns: ordered.map(turn =>
    turn.status === 'inProgress' ? restoreTurnTiming(turn, previous.get(turn.id)) : turn) };
}
