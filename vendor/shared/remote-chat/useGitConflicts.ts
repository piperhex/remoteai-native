import { useEffect, useState } from 'react';
import type { GitChanges, GitClient, GitConflict } from './gitTypes';
import { gitErrorText } from './useGitRequests';

interface Options {
  wholeFile?: boolean;
  client: GitClient; cwd: string; scope: object; changes: GitChanges | null; enabled: boolean; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>; load: () => Promise<void>;
  isCurrent: () => boolean; setNotice: (notice: string) => void;
}

/** Keep the editor snapshot stable during polling; the host validates it again before writing. */
export function useGitConflicts(options: Options) {
  const { client, cwd, scope, enabled, busy, run, load, isCurrent, setNotice } = options;
  const [conflictPath, setConflictPath] = useState<string | null>(null);
  const [conflict, setConflict] = useState<GitConflict | null>(null);
  const [wholeFilePath, setWholeFilePath] = useState<string>();
  const reset = () => { setConflictPath(null); setConflict(null); setWholeFilePath(undefined); };
  useEffect(reset, [scope]);
  const openConflict = (path: string) => {
    if (!enabled || busy) return;
    setConflictPath(path); setConflict(null); setWholeFilePath(undefined);
    return run(async () => {
      try {
        const value = await client.conflict(cwd, path);
        if (isCurrent()) setConflict(value);
      } catch (error) {
        // Act only on the protocol status. Legacy peers retain the original text-editor error.
        if (!options.wholeFile || gitErrorText(error) !== 'client.gitConflict.unsupported') throw error;
        if (isCurrent()) { setConflictPath(null); setWholeFilePath(path); }
      }
    });
  };
  const saveConflict = (content: string | null) => run(async () => {
    if (!conflict) return;
    await client.resolveConflict({ cwd, path: conflict.path, version: conflict.version, content });
    if (!isCurrent()) return;
    setConflictPath(null); setConflict(null); setNotice('client.gitConflict.saved');
    await load();
  });
  const continueIntegration = () => run(async () => {
    const state = options.changes?.integration;
    if (!state || options.changes?.files.some(file => file.conflict)) return;
    try {
      await client.continueIntegration(cwd, state.version);
      if (isCurrent()) setNotice(state.kind === 'stash'
        ? 'client.gitUpdate.recoveryClosed' : 'client.gitConflict.continued');
    } finally { if (isCurrent()) await load(); }
  });
  return { conflictPath, conflict, wholeFilePath, openConflict, saveConflict, continueIntegration,
    closeConflict: () => { if (!busy) reset(); } };
}
