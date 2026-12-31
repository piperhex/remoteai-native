import { useEffect, useMemo, useState } from 'react';
import { remoteProjectChoices, type ProjectSources } from '../../cli-gui/projectChoices';
import { directoryProject, distinctChatProjects } from '../projectDirectories';
import { projectDisplayPath, projectIdentity } from '../../chat/projectPaths';
import { remoteProjectRunning } from '../../conversation/projectBranchActivity';
import { canSelectProject } from '../projects';
import type { ChatController } from './controller';
import type { ChatProject, ChatState } from './types';

export interface ProjectSwitchProps {
  state: ChatState;
  controller: ChatController;
  cli?: ProjectSources;
  active: boolean;
  /** Phones can keep the directory picker mounted while background polling is paused. */
  pickerActive?: boolean;
  workspace?: { cwd: string; disabled: boolean; branchDisabled?: boolean; choose: (cwd: string) => void };
}

/** Share project choices and selection guards across the mobile and web composers. */
export function useProjectSwitch(props: ProjectSwitchProps) {
  const { state, controller, active, pickerActive = active, workspace, cli } = props;
  const [screen, setScreen] = useState<'projects' | 'create' | 'git' | null>(null);
  const [gitBusy, setGitBusy] = useState(false);
  const [saved, setSaved] = useState<ChatProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const [revision, setRevision] = useState(0);
  const cwd = projectDisplayPath(workspace?.cwd ?? state.selected?.cwd ?? state.draftProject?.cwd ?? '');
  const disabled = !pickerActive || !!state.workspaceBusy || (workspace ? workspace.disabled : !canSelectProject(state));
  const projectRunning = remoteProjectRunning(cwd, state, cli);
  const branchDisabled = workspace ? workspace.branchDisabled ?? workspace.disabled
    : state.selectedArchived || state.sending || !!state.projectActionBusy;
  const showGit = screen === 'git' && (!disabled || (pickerActive && gitBusy));
  useEffect(() => {
    if (disabled && !showGit) { setScreen(null); setGitBusy(false); }
  }, [disabled, showGit]);
  // A form (and any credentials entered in it) belongs to the original computer and project.
  useEffect(() => { setScreen(null); setSaved([]); setGitBusy(false); }, [controller, cwd]);
  useEffect(() => {
    if (screen !== 'projects' || disabled) return;
    let cancelled = false;
    setLoading(true); setError('');
    void controller.guiTools.projects.list()
      .then(projects => { if (!cancelled) setSaved(projects); })
      .catch(() => { if (!cancelled) setError('项目列表未能加载，请重新打开重试。'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [controller, screen, disabled, revision]);
  const projects = useMemo(() => {
    const known = remoteProjectChoices(state, cli, saved);
    const activeKey = projectIdentity(cwd);
    const draft = state.draftProject;
    if (cwd) known.push(draft && projectIdentity(draft.cwd) === activeKey ? draft : directoryProject(cwd));
    return distinctChatProjects(known).map(project =>
      projectIdentity(project.cwd) === activeKey ? { ...project, cwd } : project);
  }, [saved, state.threads, state.sidebar, state.archived, state.draftProject, cli?.sessions, cli?.projects,
    cli?.archived, cwd]);
  const choose = (project: ChatProject | null) => {
    if (disabled) return;
    setSelectionError('');
    setGitBusy(false);
    setScreen(null);
    if (workspace) { workspace.choose(project?.cwd ?? ''); return; }
    if (!project && state.selected) {
      void controller.moveThreadToProject(state.selected.id, '').catch(cause => {
        setSelectionError(cause instanceof Error ? cause.message : String(cause));
        setScreen('projects');
      });
      return;
    }
    void controller.selectProject(project);
  };
  return { cwd, disabled, screen, projects, loading, error: selectionError || error, choose,
    showGit, gitJob: { connected: state.ready && active, onBusyChange: setGitBusy },
    branchPicker: active && state.ready && cwd
      ? { cwd, controller, projectRunning, disabled: branchDisabled || !!state.workspaceBusy }
      : undefined,
    label: projects.find(project => project.cwd === cwd)?.label ?? '',
    open: () => { if (!disabled) { setSelectionError(''); setScreen('projects'); } },
    create: () => { if (!disabled) setScreen('create'); },
    git: () => { if (!disabled) setScreen('git'); },
    close: () => { setScreen(null); setGitBusy(false); },
    retry: () => { setSelectionError(''); setRevision(value => value + 1); } };
}
