import { useCallback, useRef, useState } from 'react';
import type { GitStatus } from '../gitWorkspace';
import { useGitRequests } from '../useGitRequests';
import type { ChatController } from './controller';

import { getGuiToolWatch } from '../toolUpdates';

export interface ProjectBranchProps { cwd: string; controller: ChatController; disabled: boolean }

// Each mounted picker belongs to one connected computer and project directory.
export function useProjectBranch({ cwd, controller, disabled }: ProjectBranchProps) {
  const [status, setStatus] = useState<GitStatus>();
  const [open, setOpen] = useState(false);
  const blocked = useRef(disabled);
  blocked.current = disabled;
  const load = useCallback(async () => {
    try { setStatus(await controller.guiTools.workspace({ operation: 'status', cwd })); }
    catch (error) { setStatus(undefined); throw error; }
  }, [controller, cwd]);
  const watch = getGuiToolWatch(controller.guiTools.workspace);
  const subscribe = useCallback((apply: (update: () => void) => void, fallback: () => void) =>
    watch!<GitStatus>({ operation: 'guiGitWorkspace', request: { operation: 'status', cwd } },
      status => apply(() => setStatus(status)), fallback), [cwd, watch]);
  const requests = useGitRequests({ scope: controller, enabled: true, load, subscribe: watch && subscribe });
  const show = () => {
    if (disabled || requests.busy) return;
    setOpen(true);
    void requests.refresh();
  };
  const choose = (branch: string) => requests.run(async () => {
    if (blocked.current || controller.snapshot().workspaceBusy || branch === status?.branch
      || !status?.branches.some(item => item.name === branch && !item.occupied)) return;
    controller.setWorkspaceBusy(true);
    try {
      setStatus(await controller.guiTools.workspace({ operation: 'switch', cwd, branch, create: false }));
      setOpen(false);
    } finally { controller.setWorkspaceBusy(false); }
  });
  return { status, open, show, choose, close: () => setOpen(false), error: requests.error,
    disabled: disabled || requests.busy };
}
