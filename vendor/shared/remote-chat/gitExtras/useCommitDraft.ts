import { useEffect, useMemo, useRef, useState } from 'react';
import { childFirst } from '../gitWorkspaceModel';
import type { GitChanges } from '../gitTypes';
import type { useSelection } from './useSelection';

interface Context {
  cwd: string;
  changes: GitChanges | null;
  selected: Record<string, string>;
  scope: object;
}

function commitTarget({ changes, cwd, selected }: Context) {
  const entries = childFirst(changes?.repositories?.filter(item => item.available) ?? []);
  const paths = entries.length ? Object.keys(selected) : [];
  const owner = (path: string) => entries.find(item => !item.path || path.startsWith(item.path + '/'));
  const entry = paths.length ? owner(paths[0]) : undefined;
  const canAmend = !paths.length || (!!entry && (!entry.path || !!entry.independent)
    && paths.every(path => owner(path) === entry));
  const root = entry?.root ?? changes?.root ?? cwd;
  const workspace = changes?.workspaces?.find(state => state.root === root) ?? changes;
  return { root, head: workspace?.head, branch: workspace?.branch, canAmend };
}

/** A suggested message belongs to one revision. Editing it makes it an ordinary, independent draft. */
export function useCommitDraft(context: Context, selection: ReturnType<typeof useSelection>, automatic: boolean) {
  const { cwd, scope, selected, changes } = context;
  const target = useMemo(() => commitTarget(context), [cwd, changes, selected]);
  const { commitOptions, setCommitOptions } = selection;
  const [message, update] = useState('');
  const [suggested, setSuggested] = useState(false);
  const previous = useRef(target);
  const setMessage = (text: string, fromRevision = false) => { setSuggested(fromRevision); update(text); };
  const setAmend = (amend: boolean, subject?: string) => {
    setCommitOptions(current => ({ ...current, amend }));
    if (amend && !automatic && !message && subject) {
      setMessage(subject.slice(0, 4000), true);
    }
  };
  useEffect(() => { setMessage(''); }, [scope]);
  useEffect(() => {
    if (commitOptions.amend && !target.canAmend) return;
    const last = previous.current;
    previous.current = target;
    if (commitOptions.amend && (last.root !== target.root || last.head !== target.head
      || last.branch !== target.branch)) {
      setCommitOptions(current => ({ ...current, amend: false }));
    }
  }, [commitOptions.amend, target, setCommitOptions]);
  useEffect(() => {
    if (!commitOptions.amend && suggested) setMessage('');
  }, [commitOptions.amend, suggested]);
  return { message, setMessage, suggested, setAmend, commitTarget: target };
}
