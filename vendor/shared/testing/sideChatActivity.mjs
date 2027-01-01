/** @typedef {import('../conversation/types').Item} Item */
/** @typedef {import('../conversation/types').Turn} Turn */

export const activityQuestion = '测试 你回复ok';
export const runningQuestion = 'git status';

/**
 * The same interim and final text has different roles in the original event stream.
 * @param {string} threadId
 * @param {string} turnId
 * @param {boolean} [running]
 * @returns {Item[]}
 */
export function activityItems(threadId, turnId, running = false) {
  /** @param {string} itemId */
  const ref = itemId => ({ threadId, turnId, itemId });
  /** @type {Item[]} */
  const items = [
    { id: 'empty', type: 'reasoning', summary: [] },
    { id: 'progress', type: 'agentMessage', phase: 'commentary', text: 'ok' },
    { id: 'status', type: 'commandExecution', commandPreview: 'git status --short --branch',
      status: running ? 'inProgress' : 'failed', detailsRef: ref('status'), exitCode: running ? null : -1 },
  ];
  if (running) return items;
  return [...items,
    { id: 'list', type: 'mcpToolCall', tool: 'list_mcp_resources', status: 'completed', detailsRef: ref('list') },
    { id: 'retry', type: 'commandExecution', commandPreview: 'git --no-optional-locks status --short --branch',
      status: 'failed', exitCode: -1, detailsRef: ref('retry') },
    { id: 'answer', type: 'agentMessage', phase: 'final_answer', text: 'ok' },
  ];
}

/**
 * @param {string} threadId
 * @param {Turn[]} turns
 * @param {NonNullable<Item['detailsRef']>} target
 * @returns {{ item: Item }}
 */
export function activityDetails(threadId, turns, target) {
  const item = turns.find(turn => turn.id === target.turnId)?.items.find(row => row.id === target.itemId);
  if (!item?.detailsRef || target.threadId !== threadId || item.detailsRef.threadId !== threadId) {
    throw new Error('Unexpected side activity');
  }
  const { detailsRef, commandPreview, ...fields } = item;
  if (item.type === 'mcpToolCall') {
    return { item: { ...fields, result: { content: [{ type: 'text', text: 'README.md' }] } } };
  }
  const error = 'CreateRestrictedToken failed: 87';
  const command = item.id === 'status' ? `pwsh -NoProfile -Command "${commandPreview}"` : commandPreview;
  const trace = Array.from({ length: 60 }, (_, index) => `trace ${index + 1}`);
  const aggregatedOutput = item.status === 'inProgress' ? 'Checking files…'
    : item.id === 'retry' ? [...trace, error].join('\n') : error;
  return { item: { ...fields, cwd: 'F:/projects/demo', command, durationMs: 1260, aggregatedOutput } };
}
