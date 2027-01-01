import type { SideChatClient, SideChatRequest } from '../../vendor/shared/conversation/sideChat/protocol';
import type { GuiEvent, Item, Turn } from '../../vendor/shared/conversation/types';
import { activityDetails, activityItems, activityQuestion, runningQuestion }
  from '../../vendor/shared/testing/sideChatActivity.mjs';

export const voiceNote = '帮我看看这个改动。';

interface Chat { name: string; turns: Turn[]; approval?: GuiEvent }

/** Keep fixture prompts on the device and exercise the actual side-chat session and event reducers. */
export function createSideChatFixture() {
  const listeners = new Set<(event: GuiEvent) => void>();
  const history = new Map<string, Chat>([['example', { name: activityQuestion, turns: [
    { id: 'test', status: 'completed', items: [{ id: 'q', type: 'userMessage', text: activityQuestion },
      ...activityItems('example', 'test')] },
  ] }]]);
  const emit = (threadId: string, sideChat: GuiEvent) => {
    listeners.forEach(listener => listener({ method: 'thread/sideChat', params: { threadId, sideChat } }));
  };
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
    if (request.action === 'read') return { thread: { id: request.sideId, turns: chat.turns }, nextCursor: null,
      approvals: chat.approval ? [chat.approval] : [] };
    const finish = (turn: Turn) => {
      chat.approval = undefined;
      emit(request.threadId, { method: 'turn/completed', params: { threadId: request.sideId, turn } });
    };
    if (request.action === 'interrupt') {
      const current = chat.turns.at(-1)!;
      current.status = 'interrupted';
      finish(current);
      return {};
    }
    if (request.action === 'respond') {
      if (!chat.approval || request.requestId !== chat.approval.id) throw new Error('Wrong approval');
      const current = chat.turns.at(-1)!;
      current.status = 'completed';
      current.items.push({ id: current.id + '-a', type: 'agentMessage', text: request.decision === 'accept'
        ? '已查看项目说明。' : '没有查看文件。' });
      finish(current);
      return {};
    }
    if (!request.localTools || !request.access) throw new Error('Expected explicit access for local tools');
    if (request.images?.length && (request.model !== 'model-b' || request.effort !== 'low')) {
      throw new Error('Wrong side model or reasoning effort');
    }
    const id = 'side-turn-' + chat.turns.length;
    const images = (request.images ?? []).map(url => ({ type: 'image', url }));
    chat.name ||= request.text || '图片与项目文件';
    const turn: Turn = { id, status: 'inProgress', items: [
      { id: id + '-q', type: 'userMessage', content: [{ type: 'text', text: request.text }, ...images] },
    ] };
    chat.turns.push(turn);
    if (request.text === runningQuestion) {
      turn.items.push(...activityItems(request.sideId, id, true));
      return { turn };
    }
    if (request.access === 'read-only' && request.text === voiceNote) {
      chat.approval = { id: 'approval-' + id, method: 'item/commandExecution/requestApproval',
        params: { threadId: request.sideId, turnId: id, reason: '查看项目说明', cwd: '/project' } };
      emit(request.threadId, chat.approval);
      return { turn };
    }
    turn.items.push({ id: id + '-tool', type: 'commandExecution', status: 'completed' });
    if (request.text !== 'stop') setTimeout(() => {
      if (turn.status !== 'inProgress') return;
      turn.status = 'completed';
      turn.items.push({ id: id + '-a', type: 'agentMessage', text: images.length
        ? '已收到图片，并查看了当前项目的文件列表。' : '已查看当前项目的文件列表。' });
      finish(turn);
    }, 450);
    return { turn };
  }
  const sideChat: SideChatClient = {
    request: async <T,>(body: SideChatRequest) => answer(body) as T,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  const toolDetails = async (target: NonNullable<Item['detailsRef']>) =>
    activityDetails(target.threadId, history.get(target.threadId)?.turns ?? [], target);
  return { sideChat, toolDetails };
}
