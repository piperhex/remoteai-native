import type { Item, Thread, Turn } from '../conversation/types';
import type { CliHistory, GuiEngine, ThreadLink } from './types';
import { cliThread } from './presentation';
import { rootSession, sessionKey } from './threadLinks';

export interface TimelineSource {
  codex?: Thread | null;
  history?: CliHistory | null;
  companion?: CliHistory;
  link?: ThreadLink;
}

export interface TimelineTurn {
  engine: GuiEngine;
  turn: Turn;
}

const scopedItems = new WeakMap<Item, Item>();
function scopedItem(item: Item, prefix: string): Item {
  const previous = scopedItems.get(item);
  if (previous?.id === prefix + item.id) return previous;
  // Native detailsRef IDs must remain untouched for lazy reads and epoch verification.
  const scoped = { ...item, id: prefix + item.id };
  scopedItems.set(item, scoped);
  return scoped;
}

function externalTurns(history: CliHistory, thread: Thread, link?: ThreadLink) {
  const engine = history.session.engine;
  const prefix = sessionKey(history.session) + ':';
  const steps = link?.segments ?? [{ engine }];
  const intervals = steps.flatMap((step, index) => step.engine === engine ? [{ ...step, index }] : []);
  const entries = new Map(history.entries.map(entry => [entry.id, entry]));
  return (thread.turns ?? []).map(turn => {
    const ordinal = entries.get(turn.id)?.ordinal;
    const index = intervals.find(step => ordinal == null || step.through === undefined
      || (typeof step.through === 'number' && ordinal <= step.through))?.index ?? intervals.at(-1)?.index ?? 0;
    const items = turn.items.map(item => scopedItem(item, prefix));
    const reviewEdits = items.filter(item => item.type === 'fileChange' && item.status === 'completed');
    return { index, engine, turn: { ...turn, id: engine + ':' + turn.id, items, reviewEdits } };
  });
}

function codexTurns(thread?: Thread | null, link?: ThreadLink) {
  const turns = thread?.turns ?? [];
  const boundaries = new Map<string, number>();
  let index = 0;
  link?.segments.forEach((segment, at) => {
    if (segment.engine !== 'codex') return;
    index = at;
    if (typeof segment.through === 'string' && segment.through && !boundaries.has(segment.through)) {
      boundaries.set(segment.through, at);
    }
  });
  // The resident history can start after any number of boundaries. Walk back from the latest interval.
  return [...turns].reverse().map(turn => {
    index = boundaries.get(turn.id) ?? index;
    return { engine: 'codex' as const, index, turn };
  }).reverse();
}

export function timelineTurns({ codex, history, companion, link }: TimelineSource): TimelineTurn[] {
  const external = [history, companion].flatMap(page => {
    const thread = cliThread(page ?? null);
    return page && thread ? externalTurns(page, thread, link) : [];
  });
  return [...codexTurns(codex, link), ...external].sort((a, b) => a.index - b.index);
}

export function conversationThread(source: TimelineSource): Thread | null {
  const { codex, history, companion, link } = source;
  if (!link && !history) return codex ?? null;
  const root = link ? rootSession(link) : history!.session;
  const external = [history, companion].find(page => page?.session.engine === root.engine);
  const thread = root.engine === 'codex' ? codex : cliThread(external ?? null);
  if (!thread) return null;
  const turns = timelineTurns(source).map(row => row.turn);
  return { ...thread, id: sessionKey(root), turns };
}
