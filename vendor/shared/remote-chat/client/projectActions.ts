import { PROJECT_EDIT_OPERATION, PROJECT_PIN_OPERATION, PROJECT_REMOVE_OPERATION } from '../projects';
import { UNSUPPORTED_OPERATION } from '../connectionErrors';
import type { ProjectEdit } from '../../chat/projectEdit';
import { projectIdentity } from '../../chat/projectPaths';
import type { SidebarSnapshot } from '../sidebar';
import type { ChatState } from './types';

export type ProjectAction = 'pin' | 'unpin' | 'remove';
type ProjectMutation = { operation: typeof PROJECT_PIN_OPERATION; cwd: string; pinned: boolean }
  | { operation: typeof PROJECT_EDIT_OPERATION; cwd: string; project: ProjectEdit }
  | { operation: typeof PROJECT_REMOVE_OPERATION; cwd: string };

export function projectActionReason(state: ChatState): string {
  if (!state.ready) return 'client.errors.connectToYourComputerFirst';
  if (state.projectActionBusy || state.workspaceBusy || state.sending || state.threadActionBusy) {
    return 'client.threadActions.waitForTheCurrentActionToFinish';
  }
  return '';
}

interface Context {
  generation: () => number;
  snapshot: () => ChatState;
  update: (patch: Partial<ChatState>) => void;
  request: (body: ProjectMutation) => Promise<SidebarSnapshot>;
  complete: (sidebar: SidebarSnapshot) => void;
}

/** Project changes are persisted on the host and shared with every connected sidebar. */
export class ProjectActions {
  constructor(private readonly context: Context) {}

  run(cwd: string, action: ProjectAction) {
    return this.submit(action === 'remove' ? { operation: PROJECT_REMOVE_OPERATION, cwd }
      : { operation: PROJECT_PIN_OPERATION, cwd, pinned: action === 'pin' });
  }

  edit(cwd: string, project: ProjectEdit) {
    return this.submit({ operation: PROJECT_EDIT_OPERATION, cwd, project });
  }

  private async submit(body: ProjectMutation) {
    const { cwd } = body;
    const reason = projectActionReason(this.context.snapshot());
    if (reason) throw new Error(reason);
    const generation = this.context.generation();
    this.context.update({ projectActionBusy: cwd });
    try {
      const sidebar = await this.context.request(body);
      if (generation !== this.context.generation() || !this.context.snapshot().ready) {
        throw new Error('client.errors.connectToYourComputerFirst');
      }
      this.context.complete(sidebar);
      const { draftProject, sidebar: current } = this.context.snapshot();
      if (!draftProject || projectIdentity(draftProject.cwd) !== projectIdentity(cwd)
        || sidebar.revision < current.revision) return;
      if (body.operation === PROJECT_REMOVE_OPERATION) this.context.update({ draftProject: null });
      if (body.operation === PROJECT_EDIT_OPERATION) {
        this.context.update({ draftProject: { cwd: body.project.path, label: body.project.name } });
      }
    } catch (error) {
      if (body.operation === PROJECT_EDIT_OPERATION && error instanceof Error
        && error.message === UNSUPPORTED_OPERATION) {
        throw new Error('client.errors.updateRemoteAiOnYourComputerAndTryAgain');
      }
      throw error;
    } finally { this.context.update({ projectActionBusy: undefined }); }
  }
}
