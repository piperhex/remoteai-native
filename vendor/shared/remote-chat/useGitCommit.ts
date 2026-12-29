import { useEffect, useRef, useState } from 'react';
import { getInterfaceLanguage } from "../localization/interfaceLanguage";
import type { GitChanges, GitClient, GitCommitRequest, GitRepository } from './gitTypes';
import { useGitSettings } from './useGitSettings';
import { useCommitDraft } from './gitExtras/useCommitDraft';
import { useSelection } from './gitExtras/useSelection';
import { isMixed } from './gitExtras/staging';
import { commitSelected } from './gitWorkspaceCommit';
import { parentLinkGuard } from './gitWorkspaceModel';
import { gitErrorText } from './useGitRequests';
import { PushFailure } from './gitExtras/pushCommit';

interface CommitSettings {
  push?: boolean;
  pushTargets?: GitCommitRequest['pushTargets'];
  onSuccess?: (hash: string) => void;
  onFailure?: (message: string, failedPush?: PushFailure) => void;
}

interface Options {
  client: GitClient; cwd: string; scope: object; changes: GitChanges | null; repository: GitRepository | null;
  selected: Record<string, string>; enabled: boolean; busy: boolean; isCurrent: () => boolean;
  run: (action: () => Promise<void>) => Promise<void>; load: () => Promise<void>;
  setNotice: (notice: string) => void; onCommitted: () => void;
}

/** Manual drafts may describe the whole change list. Commits always use an explicit selection. */
export function useGitCommit(options: Options) {
  const { client, cwd, scope, changes, repository, selected, enabled, busy, isCurrent,
    run, load, setNotice, onCommitted } = options;
  const selection = useSelection(scope, selected);
  const preferences = useGitSettings(client, enabled);
  const { autoMessage, settingsBusy } = preferences;
  const draft = useCommitDraft(options, selection, autoMessage);
  const { message, setMessage } = draft;
  const stagingAvailable = !!client.staging && repository?.syncVersion === 1;
  const mixedSelected = !!changes?.files.some(file => isMixed(file) && selected[file.path] === file.version);
  const [generatingMessage, setGeneratingMessage] = useState(false);
  const available = useRef(enabled);
  available.current = enabled;
  useEffect(() => { setGeneratingMessage(false); }, [scope]);
  const ready = enabled && !busy && !settingsBusy && !!changes?.files.length && !changes.integration
    && !changes.files.some(file => file.conflict) && (!mixedSelected || stagingAvailable);
  const canPreviewCommit = ready && Object.keys(selected).length > 0;
  const canGenerateMessage = ready && !autoMessage && !message.trim();
  const canPush = (stagingAvailable && !!client.sync)
    || (!!changes?.branch && !!repository?.upstream && !!repository.remotes.length);
  const canCommit = canPreviewCommit && (autoMessage || !!message.trim());
  const snapshot = (): Omit<GitCommitRequest, 'message'> => {
    const files = Object.entries(selected).map(([path, version]) => ({ path, version }));
    return { cwd, head: changes?.head ?? null, files, ...parentLinkGuard(changes, files), ...(stagingAvailable && {
      selection: { ...selection.commitOptions, ...selection.fileSelection(files) },
    }) };
  };
  const generate = async (input: ReturnType<typeof snapshot>) => {
    setGeneratingMessage(true);
    try {
      const { parentLinks: _localGuard, ...request } = input;
      const result = await client.generateMessage({ ...request, language: getInterfaceLanguage() });
      if (!result.message.trim() || result.message.length > 4000) {
        throw new Error('未能生成提交说明，请重试或手动填写。');
      }
      return result.message.trim();
    } finally { if (isCurrent()) setGeneratingMessage(false); }
  };
  const generateMessage = () => {
    if (!canGenerateMessage || !changes) return Promise.resolve();
    // Never put the draft-only fallback into the commit snapshot or change any checkboxes.
    const input = canPreviewCommit ? snapshot() : {
      cwd, head: changes.head, files: changes.files.map(({ path, version }) => ({ path, version })),
      ...(stagingAvailable && { selection: {} }),
    };
    return run(async () => {
      const generated = await generate(input);
      if (isCurrent() && available.current) setMessage(generated);
    });
  };
  const commit = (settings: CommitSettings = {}) => {
    if (!canCommit || (settings.push && !canPush)) return Promise.resolve();
    const input = snapshot();
    const submit = async () => {
      const commitMessage = autoMessage ? await generate(input) : message.trim();
      if (!isCurrent() || !available.current) return;
      if (autoMessage) setMessage(commitMessage);
      let result: { hash: string };
      try {
        const request = { ...input, message: commitMessage,
          ...(settings.pushTargets && { pushTargets: settings.pushTargets }) };
        if (settings.push && client.commitAndPush) result = await client.commitAndPush(request);
        else if (!client.commitAndPush && input.selection) {
          result = await commitSelected(client, request, changes!.branch);
        }
        else result = await client.commit(request);
      } catch (error) {
        // A multi-repository submission can complete a child before a later repository fails.
        await load();
        throw error;
      }
      if (!isCurrent()) return;
      onCommitted(); selection.resetSelection(); setMessage(''); setNotice(`已提交 ${result.hash.slice(0, 8)}`);
      let failure: unknown;
      if (settings.push && client.commitAndPush) setNotice('提交并推送完成');
      if (settings.push && !client.commitAndPush) {
        try {
          await client.action({ cwd, action: 'push', head: result.hash, branch: changes!.branch });
          if (isCurrent()) setNotice('提交并推送完成');
        } catch (error) {
          failure = error;
          if (isCurrent()) setNotice('提交已完成，推送未完成。请稍后重试推送。');
        }
      }
      if (!isCurrent()) return;
      try { await load(); } catch (error) { failure ??= error; }
      if (failure) throw failure;
      if (isCurrent()) settings.onSuccess?.(result.hash);
    };
    return run(async () => {
      try { await submit(); }
      catch (error) {
        if (isCurrent()) settings.onFailure?.(gitErrorText(error), error instanceof PushFailure ? error : undefined);
        throw error;
      }
    });
  };
  return { ...preferences, ...selection, ...draft, generatingMessage, generateMessage,
    stagingAvailable, mixedSelected, commitSnapshot: snapshot,
    canGenerateMessage, canPreviewCommit, commit, canCommit, canCommitAndPush: canCommit && canPush };
}
