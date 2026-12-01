import type { Content, Item, MessageInput, Turn } from "./types";
import { visibleUserMessage } from "../chat/conversationContext";
import { mergeItemLifecycle } from './itemStatus';

/** Replace local echoes in submission order; server IDs handle repeated lifecycle notifications. */
export function mergeMessageItems(previous: Item[], incoming: Item[]): Item[] {
  const items = previous.map(visibleUserMessage);
  const indices = new Map(items.map((item, index) => [item.id, index]));
  for (const source of incoming) {
    const item = visibleUserMessage(source);
    let index = indices.get(item.id) ?? -1;
    if (index === -1 && item.type === "userMessage" && !item.localEcho) {
      index = items.findIndex((entry) => entry.localEcho);
    }
    if (index === -1) {
      indices.set(item.id, items.length);
      items.push(item);
      continue;
    }
    indices.delete(items[index].id);
    indices.set(item.id, index);
    items[index] = { ...mergeItemLifecycle(items[index], item), localEcho: item.localEcho };
  }
  return items;
}

type SentMessage = MessageInput & { id: string };
// Upload bytes and skill types cannot be reconstructed from display mentions. The host keeps the
// original inputs only for the lifetime of their echo, without serializing them to other clients.
const originalInputs = new WeakMap<NonNullable<Item['content']>, MessageInput[]>();

export function interruptedInputs(turn?: Turn): MessageInput[] | undefined {
  if (turn?.status !== 'interrupted') return;
  const items = turn.items.filter(item => item.type !== 'modelChange');
  const [echo] = items;
  return items.length === 1 && echo.type === 'userMessage' && echo.localEcho && echo.content
    ? originalInputs.get(echo.content) : undefined;
}

function messageContent(message: SentMessage): Content[] {
  return [
    { type: "text", text: message.text },
    ...message.images.map((image) => image.startsWith("data:")
      ? { type: "image", url: image } : { type: "localImage", path: image }),
    ...message.skills.map((skill) => ({ type: "mention", name: skill.name, path: skill.path })),
    ...(message.attachments ?? []).map((attachment) => ({
      type: "mention", name: attachment.name, path: attachment.path,
    })),
  ];
}

/** A batch is one server user message. Keep it visible until that message is delivered. */
export function withSentMessage(turn: Turn, messages: SentMessage[], userMessageIndex: number): Turn {
  if (!messages.length || turn.items.filter((item) => item.type === "userMessage").length > userMessageIndex) return turn;
  const item = visibleUserMessage({ id: `sent-${messages[0].id}`, type: "userMessage", localEcho: true,
    content: messages.flatMap(messageContent) });
  originalInputs.set(item.content!, messages.map(({ text, images, skills, attachments, transferMode }) =>
    ({ text, images, skills, attachments, transferMode })));
  return { ...turn, items: userMessageIndex === 0 ? [item, ...turn.items] : [...turn.items, item] };
}
