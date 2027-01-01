import type { StagingRequest, StagingResponse } from './staging';
import type { SyncRequest, SyncResponse } from './sync';
import type { TimelineRequest, TimelineResponse } from './timeline';
import type { WorkspaceRequest, WorkspaceResponse } from './workspace';
import { withGuiToolWatch, type WatchGuiTool } from '../toolUpdates';

/** Versioned chat operation. Older peers reject unknown operations before executing Git. */
export const GIT_WORKFLOW = 'guiGitWorkflowV1';

/** Only an opaque job handle can be observed. Start, cancel and credentials stay on explicit RPCs. */
export function projectStatusWatch(body: Record<string, unknown>) {
  const { operation, tool, cwd, request } = body;
  if (operation !== GIT_WORKFLOW || tool !== 'sync' || typeof cwd !== 'string'
    || cwd.length > 4096 || cwd.includes('\0') || (cwd && !cwd.trim())
    || !request || typeof request !== 'object' || Array.isArray(request)) return;
  const { action, job } = request as Record<string, unknown>;
  if (action !== 'projectStatus' || typeof job !== 'string' || Object.keys(request).length !== 2
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(job)) return;
  return { operation, tool, cwd, request: { action, job } };
}

// Unknown requests are never treated as repeatable reads by the agent channel or its replay cache.
const queries: Record<keyof GitExtensions | 'checks', ReadonlySet<string>> = {
  checks: new Set(['snapshot']),
  staging: new Set(['diff', 'options', 'preview', 'source']),
  sync: new Set(['inspect', 'scan', 'preview', 'compare', 'checkPush', 'projectStatus']),
  timeline: new Set(['search', 'resolve', 'unpicked', 'details', 'compare', 'plan', 'conflicts',
    'revisionFile', 'fileHistory']),
  workspace: new Set(['saves', 'savedFiles', 'savedDiff', 'diffContext', 'diffBlame', 'patch', 'patchCheck',
    'trees', 'treeFiles',
    'treeDiff', 'acceptPreview', 'pullRequests', 'pullRequest', 'pullDiff', 'prCreateTarget', 'groups']),
};

export function gitWorkflowRead(body: Record<string, unknown>) {
  const { tool, request } = body;
  if (body.operation !== GIT_WORKFLOW || typeof tool !== 'string' || !Object.hasOwn(queries, tool)
    || !request || typeof request !== 'object' || !('action' in request) || typeof request.action !== 'string') {
    return false;
  }
  return queries[tool as keyof typeof queries].has(request.action);
}

export interface GitExtensions {
  staging: (cwd: string, request: StagingRequest) => Promise<StagingResponse>;
  sync: (cwd: string, request: SyncRequest) => Promise<SyncResponse>;
  timeline: (cwd: string, request: TimelineRequest) => Promise<TimelineResponse>;
  workspace: (cwd: string, request: WorkspaceRequest) => Promise<WorkspaceResponse>;
}

type Call = {
  [K in keyof GitExtensions]: { tool: K; cwd: string; request: Parameters<GitExtensions[K]>[1] }
}[keyof GitExtensions];

export function gitExtensions(send: <T>(call: Call) => Promise<T>, watch?: WatchGuiTool): GitExtensions {
  return {
    staging: (cwd, request) => send({ tool: 'staging', cwd, request }),
    sync: withGuiToolWatch<GitExtensions['sync']>((cwd, request) => send({ tool: 'sync', cwd, request }), watch),
    timeline: (cwd, request) => send({ tool: 'timeline', cwd, request }),
    workspace: (cwd, request) => send({ tool: 'workspace', cwd, request }),
  };
}
