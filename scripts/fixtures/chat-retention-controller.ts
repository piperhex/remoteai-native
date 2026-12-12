import { ChatController as SharedController } from '../../vendor/shared/remote-chat/client/controller';
import { historyDelta, type HistoryVersion } from '../../vendor/shared/remote-chat/historySync';
import type { Thread } from '../../src/chat/types';

export const thread: Thread = { id: 'retention', cwd: '/project', preview: '', updatedAt: 1, turns: [
  { id: 'turn', status: 'completed', items: Array.from({ length: 12 }, (_, index) => ({
    id: `answer-${index}`, type: 'agentMessage', phase: 'final_answer',
    text: `历史消息 ${index + 1}\n\n切回来后，聊天内容和阅读位置应当保留。`,
  })) },
] };

// Only the isolated Metro fixture substitutes the transport. The production hook and controller stay real.
export class ChatController extends SharedController {
  constructor() {
    let reads = 0;
    let connected = false;
    super(events => ({
      start: () => {
        if (connected) return;
        connected = true;
        events.mode('relay');
        events.ready();
      },
      stop: () => { connected = false; },
      request: async <T,>(method: string, body?: { operation?: string; known?: HistoryVersion }) => {
        if (body?.operation === 'syncHistory') {
          if (reads++) await new Promise(resolve => setTimeout(resolve, 5000));
          return historyDelta(thread, body.known) as T;
        }
        return (method === 'connect' ? [] : { data: [], nextCursor: null }) as T;
      },
    }));
  }
}
