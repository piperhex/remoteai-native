import type { SideChatClient, SideChatRequest } from '../../vendor/shared/conversation/sideChat/protocol';
import type { GuiEvent, Turn } from '../../vendor/shared/conversation/types';

/** Keep fixture prompts on the device and exercise the actual side-chat session and event reducers. */
export function createSideChatFixture(): SideChatClient {
  const listeners = new Set<(event: GuiEvent) => void>();
  const history = new Map<string, { name: string; turns: Turn[] }>();
  function answer(request: SideChatRequest) {
    if (request.threadId !== 'codex-history') throw new Error('Unexpected parent');
    if (request.action === 'list') return { supported: true, nextCursor: null,
      data: [...history].map(([id, chat]) => ({ id, name: chat.name, updatedAt: Date.now() / 1000 })) };
    if (request.action === 'create') {
      const id = 'side-' + history.size;
      history.set(id, { name: '', turns: [] });
      return { id, supported: true };
    }
    const chat = history.get(request.sideId);
    if (!chat) throw new Error('Unknown child');
    if (request.action === 'read') return { thread: { id: request.sideId, turns: chat.turns }, nextCursor: null };
    const emit = (turn: Turn) => {
      const sideChat = { method: 'turn/completed', params: { threadId: request.sideId, turn } };
      listeners.forEach(listener => listener({ method: 'thread/sideChat',
        params: { threadId: request.threadId, sideChat } }));
    };
    if (request.action === 'interrupt') {
      const current = chat.turns.at(-1)!;
      current.status = 'interrupted';
      emit(current);
      return {};
    }
    if (!request.localTools) throw new Error('Expected local tools');
    if (request.images?.length && (request.model !== 'model-b' || request.effort !== 'low')) {
      throw new Error('Wrong side model or reasoning effort');
    }
    const id = 'side-turn-' + chat.turns.length;
    const images = (request.images ?? []).map(url => ({ type: 'image', url }));
    chat.name ||= request.text || '图片与项目文件';
    const turn: Turn = { id, status: 'inProgress', items: [
      { id: id + '-q', type: 'userMessage', content: [{ type: 'text', text: request.text }, ...images] },
      { id: id + '-tool', type: 'commandExecution', status: 'completed' },
    ] };
    chat.turns.push(turn);
    if (request.text !== 'stop') setTimeout(() => {
      if (turn.status !== 'inProgress') return;
      turn.status = 'completed';
      turn.items.push({ id: id + '-a', type: 'agentMessage', text: images.length
        ? '已收到图片，并查看了当前项目的文件列表。' : '已查看当前项目的文件列表。' });
      emit(turn);
    }, 450);
    return { turn };
  }
  return {
    request: async <T,>(body: SideChatRequest) => answer(body) as T,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
