import { createContext } from "react";
import { hostedFetch, invoke, isHostedWebApp } from "../platform/localBackend";
import { startHostedDownload, type HostedDownloadTicket } from '../platform/hostedDownload';
import { uiText } from '../localization/uiText';
import type { FileTarget, FileAction, FileActionResult, FileApplication } from '../remote-chat/files';
export type { FileAction, FileActionResult, FileApplication } from '../remote-chat/files';

export const FileThreadContext = createContext<string | null>(null);

// Only used without a remote FileEnvironmentContext.
export const fileApi = {
  applications: () => invoke<FileApplication[]>(isHostedWebApp
    ? 'codex_gui_hosted_file_applications' : "codex_gui_file_applications"),
  perform: (target: FileTarget, action: FileAction): Promise<FileActionResult> => isHostedWebApp
    ? performHosted(target, action)
    : invoke<FileActionResult>("codex_gui_file_action", { request: { target, action } }),
};

async function performHosted(target: FileTarget, action: FileAction): Promise<FileActionResult> {
  if (action.type === 'copyFile' || action.type === 'open' && action.application === 'other') {
    throw new Error(uiText('client.errors.theOperationFailedPleaseTryAgain'));
  }
  if (action.type !== 'saveAs') {
    return invoke<FileActionResult>('codex_gui_hosted_file_action', { request: { target, action } });
  }
  const response = await hostedFetch('/__codex_switch__/files/specialized/conversation-file', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target }),
  });
  if (!response.ok) throw new Error(uiText('client.shared.downloadFailedPleaseTryAgain'));
  const ticket = await response.json() as HostedDownloadTicket;
  startHostedDownload(ticket);
  return { path: target.path, saved: true };
}
