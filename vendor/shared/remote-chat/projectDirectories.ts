import type { ChatProject } from './client/types';
import { groupByProject, projectDisplayPath } from '../chat/projectPaths';

export interface ProjectDirectory {
  name: string; path: string;
  /** Older hosts only return folders. */
  directory?: boolean; modified?: number | null; size?: number | null;
}
export interface ProjectDirectoriesResponse {
  directory: string;
  parent: string | null;
  entries: ProjectDirectory[];
  truncated: boolean;
  /** Known folders on the host computer; older hosts may omit them. */
  shortcuts?: Partial<Record<'home' | 'desktop' | 'downloads' | 'documents' | 'pictures' | 'videos', string | null>>;
}
export interface ProjectPickerProps {
  title?: string;
  cwd?: string;
  load: (directory: string, includeFiles?: boolean) => Promise<ProjectDirectoriesResponse>;
  mutate?: import('../project-browser/protocol').ProjectBrowserClient['mutate'];
  projects?: { cwd: string; label: string }[];
  choose: (project: ChatProject) => void;
  close: () => void;
}

export function createProjectDirectoryLoader(request: (body: {
  operation: 'projectDirectories'; directory: string; includeFiles: boolean;
}) => Promise<ProjectDirectoriesResponse>): ProjectPickerProps['load'] {
  return (directory, includeFiles = false) => request({ operation: 'projectDirectories', directory, includeFiles });
}

export function directoryProject(directory: string): ChatProject {
  directory = projectDisplayPath(directory);
  const label = directory.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) || directory;
  return { cwd: directory, label };
}

/** Saved labels take precedence over folder names from the thread list. */
export function distinctChatProjects(projects: readonly ChatProject[]): ChatProject[] {
  return groupByProject(projects.filter(item => item.cwd), item => item.cwd)
    .map(({ cwd, data }) => ({ cwd, label: data[0].label }));
}
