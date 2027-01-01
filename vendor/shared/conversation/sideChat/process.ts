import { useState } from 'react';
import { activityPreview } from '../../chat/activityPreview';
import { commandPreview, commandStatusKey } from '../../chat/commandPreview';
import { messageLabel } from '../../chat/messageDetails';
import { groupTurnItems } from '../../chat/turnGroups';
import type { MessageKey, MessageTranslator } from '../../localization/messages';
import { isFailedActivity } from '../turnRequestErrors';
import type { Item, Turn } from '../types';

const statusKeys: Record<string, MessageKey> = {
  inProgress: 'client.chat.inProgress', completed: 'client.chat.completed', failed: 'client.taskReview.failed',
  declined: 'client.chat.declined', interrupted: 'client.chat.stopped',
};

/** Match the main conversation's phase boundaries, including older replies without a phase. */
export function sideChatGroups(turn: Turn) {
  return groupTurnItems(turn.items.filter(item => {
    if (item.type === 'reasoning' || item.type === 'plan' || item.type === 'agentMessage') {
      return processText(item)?.trim();
    }
    return true;
  }));
}

function hasDetails(item: Item) {
  return Boolean(item.detailsRef || item.command || item.aggregatedOutput || item.changes?.length
    || item.arguments || item.result || item.output);
}

function failedActivity(item: Item) {
  return item.status !== 'declined' && item.status !== 'interrupted' && isFailedActivity(item);
}

export function sideActivity(item: Item, t: MessageTranslator) {
  const failed = failedActivity(item);
  const status = failed ? 'failed' : item.status;
  const statusKey = statusKeys[status ?? ''];
  const command = item.type === 'commandExecution' && (item.commandPreview || commandPreview(item.command ?? ''));
  // Older hosts only send type and status. Keep those rows readable without an empty disclosure.
  const text = command ? [t(commandStatusKey(status)), command]
    : [t(messageLabel(item)), item.tool || item.name, statusKey && t(statusKey)];
  return { title: activityPreview(text.filter(Boolean).join(' · ')), expandable: hasDetails(item), failed };
}

export function processText(item: Item) {
  if (item.type === 'reasoning') return item.summary?.join('\n\n');
  if (item.type === 'agentMessage' || item.type === 'plan') return item.text;
}

/** Follow the turn until the user explicitly toggles a group or inspects an item. */
export function useSideProcess(items: Item[], turn: Turn) {
  const [choice, setChoice] = useState<boolean>();
  const expanded = choice ?? (turn.status !== 'completed' || items.at(-1) === turn.items.at(-1));
  return {
    standalone: items.length === 1 && !processText(items[0]) && !hasDetails(items[0]),
    expanded, toggle: () => setChoice(!expanded), inspect: () => setChoice(true),
    failed: items.some(failedActivity), running: turn.status === 'inProgress',
  };
}
