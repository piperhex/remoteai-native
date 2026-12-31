import type { GitClient } from '../../remote-chat/gitTypes';
import type { DiffContextTarget } from '../../remote-chat/gitExtras/workspace';
import { sourceLines, type ComparisonSource } from './folding';

export type ContextReader = (preview: boolean) => Promise<ComparisonSource>;

async function legacySource(client: GitClient, root: string, target: DiffContextTarget, working: boolean) {
  if (target.kind === 'revision' && client.timeline) {
    const { commit, path } = target;
    const result = await client.timeline(root, { action: 'revisionFile', commit, path });
    if (result.kind === 'revisionFile' && result.commit.hash === commit && result.path === path
      && !result.truncated) return result.text;
  }
  if (target.kind === 'staging' && working && client.staging) {
    const { file, head } = target;
    const result = await client.staging(root, { action: 'source', file, head });
    if (result.kind === 'source') return result.text;
  }
  throw new Error('client.gitStaging.sourceUnavailable');
}

function missingOperation(reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason);
  return message.includes('client.gitExtras.unsupported') || /unknown variant .diffContext./i.test(message);
}

/** Older peers can supply an exact timeline revision or the matching working copy only. */
export function contextReader(client: GitClient, root: string, target: DiffContextTarget,
  working = false): ContextReader | undefined {
  const fallback = target.kind === 'revision' && client.timeline
    || target.kind === 'staging' && working && client.staging;
  if (!client.workspace && !fallback) return;
  return async preview => {
    if (client.workspace) {
      try {
        const result = await client.workspace(root, { action: 'diffContext', target, preview });
        if (result.kind === 'diffContext') return result;
      } catch (error) {
        // A changed digest, missing file or access error must never fall through to another source.
        if (!fallback || !missingOperation(error)) throw error;
      }
    }
    const text = await legacySource(client, root, target, working);
    return { text, lines: sourceLines(text).length };
  };
}
