import { invoke, isHostedWebApp } from "../../platform/localBackend";
import type { FileReference } from "../../conversation/fileReference";
import type { FilePreviewData } from '../../remote-chat/files';
export type { FilePreviewData, PreviewKind } from '../../remote-chat/files';

type WorkspaceTarget = FileReference & { threadId: string | null };
export type DownloadPreviewTarget = { downloadId: string; owner: string } | { browserPdfId: string };

async function openPreview(target: WorkspaceTarget | DownloadPreviewTarget) {
  const data = await invoke<FilePreviewData | null>("codex_gui_open_file_preview", { target });
  // Resolve against the listener, including when it is reached from another computer.
  return data && isHostedWebApp ? { ...data, url: new URL(data.url, window.location.origin).href } : data;
}

export const openDownloadPreview = (target: DownloadPreviewTarget) => openPreview(target);

export const filePreviewApi = {
  open: (target: WorkspaceTarget) => openPreview(target),
  close: (sessionId: string) => invoke<void>("codex_gui_close_file_preview", { sessionId }),
};
