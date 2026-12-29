import { useEffect, useState } from 'react';
import { useConversationWorkspace } from '../../chat/useConversationWorkspace';
import { remoteProjectRunning } from '../../conversation/projectBranchActivity';
import { branchKey, branchOption, checkoutRequest, currentBranch, type BranchChoice } from '../gitWorkspace';
import type { ChatController } from './controller';

export interface ProjectBranchProps {
  cwd: string; controller: ChatController; disabled: boolean; projectRunning?: boolean;
}

// Each mounted picker belongs to one connected computer and project directory.
export function useProjectBranch({ cwd: key, controller, disabled, projectRunning }: ProjectBranchProps) {
  const { cwd, tools } = controller.projectClients.forWorkspace(key);
  const git = useConversationWorkspace({ cwd, request: tools.workspace, enabled: !!cwd,
    onBusyChange: controller.setWorkspaceBusy });
  const [open, setOpen] = useState(false);
  const blocked = disabled || !!projectRunning;
  const locked = blocked || git.busy || git.loading;
  useEffect(() => {
    if (blocked && !git.busy) setOpen(false);
  }, [blocked, git.busy]);
  const show = () => {
    if (blocked || git.busy) return;
    setOpen(true);
    void git.refresh('branches');
  };
  const choose = async (item: BranchChoice) => {
    const state = controller.snapshot();
    if (locked || !git.status || state.workspaceBusy || remoteProjectRunning(key, state)
      || item.occupied || currentBranch(item, git.status)) return;
    if (await git.run(checkoutRequest(cwd, item))) setOpen(false);
  };
  const options = (items: BranchChoice[] = []) => {
    const status = git.status;
    if (!status || !open) return [];
    return items.map(item => {
      const { selected, disabled, destination } = branchOption(item, status);
      return { item, key: branchKey(item), selected, destination, disabled: locked || disabled,
        choose: () => void choose(item) };
    });
  };
  const fetch = git.status?.remoteBranches && (() => {
    if (!locked && !controller.snapshot().workspaceBusy) void git.run({ operation: 'fetch', cwd });
  });
  return { status: git.status, open, show, close: () => setOpen(false), error: git.error, disabled: locked,
    local: options(git.status?.branches), remote: options(git.status?.remoteBranches), fetch };
}
