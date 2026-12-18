import { uiText } from '../../localization/uiText';
import { conversationTps, type ConversationMetrics } from '../../remote-chat/conversationMetrics';
import { formatTokens } from '../../remote-chat/usage';
import { PROCESSING_LABELS } from '../processing';
import { SECOND_MS } from '../turnTiming';

export type AgentStatus = 'pendingInit' | 'running' | 'waitingOnApproval' | 'waitingOnUserInput'
  | 'completed' | 'failed' | 'interrupted' | 'closed';

export interface RunningAgent {
  id: string;
  parentId: string;
  rootTurnId: string;
  path: string | null;
  nickname: string | null;
  model: string | null;
  reasoningEffort: string | null;
  status: AgentStatus;
  elapsedMs: number | null;
  totalTokens: number | null;
  metrics: ConversationMetrics | null;
  activity: {
    toolCount: number;
    fileCount: number;
    files: string[];
    message: string | null;
    activeTool: string | null;
  } | null;
}

export type ReadRunningAgents = (threadIds: string[]) => Promise<RunningAgent[]>;

export function meanTps(speeds: (number | null)[]) {
  const measured = speeds.filter((speed): speed is number => speed !== null);
  return measured.length ? measured.reduce((sum, speed) => sum + speed, 0) / measured.length : null;
}

export function agentMeanTps(agents: RunningAgent[]) {
  return meanTps(agents.map(agent => conversationTps(agent.metrics)));
}

export function agentName(agent: RunningAgent) {
  return agent.path?.split('/').filter(Boolean).at(-1) || agent.nickname || agent.id.slice(0, 8);
}

export function agentModel(agent: RunningAgent) {
  const model = agent.model?.replace(/^gpt-/i, 'GPT-');
  return [model, agent.reasoningEffort].filter(Boolean).join(' · ');
}

const statusKeys = {
  pendingInit: 'client.runningAgents.loading', running: 'client.chat.inProgress',
  waitingOnApproval: 'client.cliGui.approval', waitingOnUserInput: 'client.runningAgents.waiting',
  completed: 'client.chat.completed', failed: 'client.taskReview.failed',
  interrupted: 'client.chat.stopped', closed: 'client.shared.closed',
} as const;
export const statusText = (status: AgentStatus) => uiText(statusKeys[status] ?? 'client.shared.awaitingStatus');

export function isActive(status: AgentStatus) {
  return status === 'running' || status === 'pendingInit' ||
    status === 'waitingOnApproval' || status === 'waitingOnUserInput';
}

export function agentProgress(agent: RunningAgent) {
  if (agent.status === 'completed' && agent.activity?.message) {
    return [statusText(agent.status), agent.activity.message].join(' · ');
  }
  if (agent.status !== 'running') return statusText(agent.status);
  const activity = agent.activity;
  if (activity?.message) return activity.message;
  switch (activity?.activeTool) {
    case 'commandExecution': return PROCESSING_LABELS.command;
    case 'fileChange': return PROCESSING_LABELS.files;
    case 'webSearch': return PROCESSING_LABELS.search;
    case 'imageGeneration': return PROCESSING_LABELS.image;
    case 'collabAgentToolCall': return PROCESSING_LABELS.collaboration;
    default: return activity?.activeTool ? PROCESSING_LABELS.tool : PROCESSING_LABELS.processing;
  }
}

export function agentTokens(total: number | null) {
  const value = total === null ? '—' : formatTokens(total).replace(/K$/, 'k');
  return uiText('client.runningAgents.tokens', { value });
}

function twoDigits(value: number) { return String(value).padStart(2, '0'); }

/** Use host elapsed time plus time since receipt, never the skew between two machines' clocks. */
export function agentDuration(agent: RunningAgent, sinceReceipt: number) {
  if (agent.elapsedMs === null) return '—';
  const elapsed = agent.elapsedMs + (isActive(agent.status) ? Math.max(0, sinceReceipt) : 0);
  const seconds = Math.floor(elapsed / SECOND_MS);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return [hours ? twoDigits(hours) : null, twoDigits(minutes % 60), twoDigits(seconds % 60)]
    .filter(Boolean).join(':');
}

export function groupAgents(agents: RunningAgent[]) {
  const byParent = new Map<string, RunningAgent[]>();
  const children = new Set<string>();
  for (const agent of agents) {
    if (children.has(agent.id) || agent.id === agent.parentId) continue;
    children.add(agent.id);
    const list = byParent.get(agent.parentId) ?? [];
    list.push(agent);
    byParent.set(agent.parentId, list);
  }
  return { byParent, children };
}
