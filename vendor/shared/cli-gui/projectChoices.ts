import { projectPath, type ProjectEntry } from '../chat/directory/projects';
import { distinctProjectPaths, projectIdentity } from '../chat/projectPaths';
import type { GuiState } from '../conversation/types';
import type { ChatProject, ChatState } from '../remote-chat/client/types';
import { PROJECT_PREFIX, projectLocation } from '../remote-chat/projectComputer';
import { directoryProject, distinctChatProjects } from '../remote-chat/projectDirectories';
import type { CliState } from './controller';

export type ProjectSources = Pick<CliState, 'sessions' | 'projects' | 'archived'>;

function indexedPaths(entries?: ProjectEntry[]) {
  return entries?.flatMap(entry => entry.key.startsWith('project:') ? [projectPath(entry.key)] : []) ?? [];
}

/** A paged directory can know about a project before loading any of its conversations. */
function cliPaths(cli?: ProjectSources) {
  if (!cli || cli.archived) return [];
  return [
    ...cli.sessions.filter(session => !session.archived && !session.backing).map(session => session.cwd),
    ...indexedPaths(cli.projects?.claude), ...indexedPaths(cli.projects?.gemini),
  ];
}

function hostPaths(paths: string[], deviceId?: string) {
  if (!deviceId) return paths.filter(path => path && !path.startsWith(PROJECT_PREFIX));
  return paths.flatMap(path => {
    const location = projectLocation(path);
    return location?.deviceId === deviceId ? [location.cwd] : [];
  });
}

export function localProjectPaths(state: Pick<GuiState,
  'projects' | 'pinnedProjects' | 'threads' | 'projectOverrides' | 'archived'>, cli?: ProjectSources) {
  const threads = state.archived ? [] : state.threads.map(thread => state.projectOverrides[thread.id] ?? thread.cwd);
  return distinctProjectPaths(hostPaths([...state.projects, ...state.pinnedProjects, ...threads, ...cliPaths(cli)]));
}

/** Never mix identically named folders on the agent and the project computer. */
export function remoteProjectChoices(state: Pick<ChatState, 'sidebar' | 'threads' | 'archived'>,
  cli: ProjectSources | undefined, saved: ChatProject[], deviceId?: string) {
  const codex = state.archived ? [] : [
    ...state.threads.map(thread => state.sidebar.threads[thread.id]?.cwd ?? thread.cwd),
    ...indexedPaths(state.sidebar.projects),
  ];
  const paths = hostPaths([...(state.sidebar.pinnedProjects ?? []), ...codex, ...cliPaths(cli)], deviceId);
  return distinctChatProjects([
    ...saved.filter(project => !project.cwd.startsWith(PROJECT_PREFIX)),
    ...paths.map(directoryProject),
  ]);
}

/** Desktop can display edited names from the sidebar before the picker loads the saved catalog. */
export function desktopProjectChoices(state: Pick<ChatState, 'sidebar' | 'threads' | 'archived'>,
  cli: ProjectSources | undefined, saved: ChatProject[], deviceId?: string) {
  const choices = remoteProjectChoices(state, cli, saved, deviceId);
  if (deviceId || state.archived) return choices;
  const names = new Map<string, string>();
  for (const thread of state.threads) {
    const info = state.sidebar.threads[thread.id];
    if (info?.projectName && info.cwd) names.set(projectIdentity(info.cwd), info.projectName);
  }
  for (const row of state.sidebar.projects ?? []) {
    if (row.label && row.key.startsWith('project:')) names.set(projectIdentity(projectPath(row.key)), row.label);
  }
  for (const project of saved) names.delete(projectIdentity(project.cwd));
  return choices.map(project => {
    const label = names.get(projectIdentity(project.cwd));
    return label ? { ...project, label } : project;
  });
}
