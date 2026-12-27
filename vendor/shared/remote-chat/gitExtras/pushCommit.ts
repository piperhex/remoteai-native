import { remoteErrorText } from '../../localization/errors';
import { displayText } from '../../localization/messages';
import type { GitClient, GitCommitRequest } from '../gitTypes';
import type { Plan } from '../gitWorkspaceCommit';
import { destinationOf, snapshotOf, type PushTarget } from './sync';

const changed = 'client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles';

/** Carry the exact failed destination through the commit flow without parsing translated copy. */
export class PushFailure extends Error {
  constructor(message: string, readonly target: PushTarget, readonly afterCommit: boolean) {
    super(message);
  }
}

/** All destinations and all user selections must be valid before publishing even the first child. */
export async function preflightPush(client: GitClient, plans: Plan[], request: GitCommitRequest) {
  const targets = request.pushTargets;
  if (targets && (targets.length !== plans.length || new Set(targets.map(t => t.root)).size !== plans.length)) {
    throw new Error(changed);
  }
  for (const { entry, head, branch } of plans) {
    const label = entry.path || entry.root;
    if (!targets) {
      const repository = await client.repository(entry.root);
      if (!repository.upstream || !repository.remotes.length) {
        throw new Error(`${label}: ${displayText('client.git.setATrackedBranchOnYourComputerFirst')}`);
      }
      continue;
    }
    const target = targets.find(item => item.root === entry.root);
    if (!client.sync || !target || target.head !== head || target.branch !== branch || target.source) {
      throw new Error(changed);
    }
    try {
      const done = await client.sync(entry.root, {
        action: 'checkPush', destination: destinationOf(target), snapshot: snapshotOf(target),
      });
      if (done.kind !== 'done') throw new Error('client.gitSync.unavailable');
    } catch (error) {
      throw new PushFailure(`${label}: ${remoteErrorText(error)}`, target, false);
    }
  }
}

/** Never silently switch a confirmed destination back to the host's configured upstream. */
export async function pushCommit(
  client: GitClient,
  plan: Plan,
  request: GitCommitRequest,
  result: { hash: string | null; branch: string | null; committed: boolean },
) {
  const root = plan.entry.root;
  if (!request.pushTargets) {
    await client.action({ cwd: root, action: 'push', head: result.hash, branch: result.branch });
    return;
  }
  const target = request.pushTargets.find(item => item.root === root);
  if (!client.sync || !target || target.source || target.branch !== result.branch || !result.hash) {
    throw new Error(changed);
  }
  try {
    const done = await client.sync(root, { action: 'push',
      destination: destinationOf(target), setUpstream: target.setUpstream,
      snapshot: { head: result.hash, branch: target.branch },
    });
    if (done.kind !== 'done') throw new Error('client.gitSync.unavailable');
  } catch (error) {
    throw new PushFailure(remoteErrorText(error), { ...target, head: result.hash }, true);
  }
}
