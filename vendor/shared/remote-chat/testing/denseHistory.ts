import type { GuiEvent, Item, Thread } from '../client/types';

// One stopped turn with hundreds of operations but only a handful of rows per screen.
const runs = [95, 70, 109, 68, 34, 126, 92, 73, 58, 143, 111, 108];

function section(count: number, index: number): Item[] {
  const number = index + 1;
  const commands = Array.from({ length: count }, (_, i): Item => ({
    id: `step-${number}-${i}`, type: 'commandExecution', status: 'completed',
    command: `检查第 ${number} 组的第 ${i + 1} 项`,
  }));
  const middle = Math.floor(count / 2);
  return [...commands.slice(0, middle), {
    id: `note-${number}`, type: 'agentMessage', phase: 'commentary',
    text: '已核对本组素材，继续检查画面、字幕和配音。',
  }, ...commands.slice(middle), {
    id: `reply-${number}`, type: 'agentMessage', phase: 'final_answer',
    text: `**第 ${number} 条已完成**\n\n电脑和手机上的演示均已录制，已核对画面和字幕。`,
  }];
}

export const denseHistory: Thread = {
  id: 'dense', name: '多端录制进度', cwd: 'F:/projects/remoteai', preview: '', updatedAt: 10,
  turns: [{ id: 'recording', status: 'failed',
    diff: 'diff --git a/demo.ts b/demo.ts\n--- a/demo.ts\n+++ b/demo.ts\n@@ -1 +1 @@\n-before\n+after\n',
    items: [{ id: 'request', type: 'userMessage', text: '请按顺序检查这 12 条录制记录。' },
      ...runs.flatMap(section)] },
  { id: 'next', status: 'completed',
    items: [{ id: 'latest', type: 'agentMessage', phase: 'final_answer', text: '已汇总全部录制记录。' }] }],
};

/** The same replies across separate stopped turns, with the file change only in the final one. */
export function multiTurnHistory(): Thread {
  const [recording, tail] = denseHistory.turns!;
  const turns = runs.map((count, i) => {
    const items = section(count, i);
    if (!i) items.unshift(recording.items[0]);
    if (i === runs.length - 1) return { ...recording, items };
    return { id: `earlier-${i}`, status: recording.status, items };
  });
  return { ...denseHistory, turns: [...turns, tail] };
}

export const liveReply: GuiEvent = { method: 'turn/started', params: { threadId: denseHistory.id, turn: {
  id: 'live-turn', status: 'inProgress',
  items: [{ id: 'live-message', type: 'agentMessage', phase: 'final_answer', text: '收到新的回复。' }],
} } };
