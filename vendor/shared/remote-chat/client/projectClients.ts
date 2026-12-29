import { createGuiToolsClient } from '../guiTools';
import type { WatchGuiTool } from '../toolUpdates';
import { projectDeviceId, PROJECT_UNAVAILABLE, projectLocation, PROJECT_PREFIX } from '../projectComputer';
import type { ProjectDirectoriesResponse } from '../projectDirectories';
import type { ProjectFilesRequest, ProjectFilesResponse } from '../projectFiles';

type Request = <T>(input: object) => Promise<T>;
type Tools = ReturnType<typeof createGuiToolsClient>;

/** Keep clients immutable so late editor saves and terminal callbacks retain their original destination. */
export class ProjectClients {
  private readonly peers = new Map<string, ReturnType<ProjectClients['create']>>();
  constructor(private readonly agent: Tools, private readonly send: Request, private readonly ready: () => boolean) {}

  private create(deviceId: string) {
    const request = <T>(input: object) => {
      if (!this.ready() || !projectDeviceId(deviceId)) return Promise.reject(new Error(PROJECT_UNAVAILABLE));
      return this.send<T>({ operation: 'agentProjectForward', deviceId, input });
    };
    const upstream = this.agent.watch;
    const watch: WatchGuiTool | undefined = upstream && ((input, receive, unavailable, disconnected) =>
      upstream({ operation: 'agentProjectForward', deviceId, input }, receive, unavailable, disconnected));
    const project = createGuiToolsClient(request, undefined, undefined, undefined, watch);
    const tools: Tools = {
      ...this.agent, files: project.files, projectBrowser: project.projectBrowser, projects: project.projects,
      review: project.review,
      workspace: project.workspace, git: { ...project.git, savedReview: this.agent.git.savedReview },
      terminal: { ...project.terminal, ssh: this.agent.terminal.ssh },
    };
    return {
      tools,
      directories: (directory: string, includeFiles = false) =>
        request<ProjectDirectoriesResponse>({ operation: 'projectDirectories', directory, includeFiles }),
      files: (options: ProjectFilesRequest) =>
        request<ProjectFilesResponse>({ ...options, threadId: undefined, operation: 'projectFiles' }),
    };
  }

  forDevice(deviceId: string) {
    const peer = this.peers.get(deviceId) ?? this.create(deviceId);
    this.peers.set(deviceId, peer);
    return peer;
  }

  forWorkspace(key: string) {
    if (!key.startsWith(PROJECT_PREFIX)) return { tools: this.agent, cwd: key, deviceId: undefined };
    const location = projectLocation(key);
    // A corrupted or obsolete key must not route to a same-named agent directory.
    const deviceId = location?.deviceId ?? '';
    return { tools: this.forDevice(deviceId).tools, cwd: location?.cwd ?? '', deviceId };
  }
}
