import { useEffect, useMemo, useState } from 'react';
import { displayError } from '../../localization/browserClient';
import type { CommitOptions } from '../../remote-chat/gitExtras/staging';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';

/** Reuse the same metadata in the editor and options dialog across background status refreshes. */
export function useCommitDefaults(panel: RemoteGit, active: boolean) {
  const target = panel.commitTarget;
  const { root, head, branch } = target;
  const read = active && panel.stagingAvailable ? panel.client.staging : undefined;
  const scope = useMemo(() => ({}), [read, root, head, branch]);
  const [state, setState] = useState<{ scope: object; options?: CommitOptions; error?: string }>();
  useEffect(() => {
    if (!read) return;
    let valid = true;
    read(root, { action: 'options' }).then(result => {
      if (result.kind !== 'options') throw new Error('client.gitStaging.unavailable');
      if (valid) setState({ scope, options: result });
    }).catch(error => {
      if (valid) setState({ scope, error: displayError(error) });
    });
    return () => { valid = false; };
  }, [read, root, scope]);
  const current = state?.scope === scope ? state : undefined;
  return { ...target, options: current?.options, error: current?.error };
}

export type CommitDefaults = ReturnType<typeof useCommitDefaults>;
