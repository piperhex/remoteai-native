import type { FileMetadata } from '../remote-chat/files';
import type { ProjectBrowserClient } from '../project-browser/protocol';
import type { BrowserHost } from '../project-browser/entryActions';
import { terminalDirectory } from '../project-browser/terminalDirectory';
import { isTerminalPath } from './pathLinks';

export interface TerminalFiles {
  metadata: (path: string) => Promise<FileMetadata>;
  browser: ProjectBrowserClient;
  host?: BrowserHost;
}

export async function terminalPathDirectory(files: TerminalFiles, path: string) {
  if (!isTerminalPath(path)) throw new Error('client.projectExplorer.loadError');
  const entry = await files.metadata(path);
  return terminalDirectory(entry);
}
