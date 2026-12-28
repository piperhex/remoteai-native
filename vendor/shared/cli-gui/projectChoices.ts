import { projectPath, type ProjectEntry } from '../chat/directory/projects';
import { distinctProjectPaths } from '../chat/projectPaths';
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
