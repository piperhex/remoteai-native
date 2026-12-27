import { uiText } from '../localization/uiText';

export interface HostedDownloadTicket { downloadPath: string; filename: string }

/** Hand an authenticated, scoped download capability to the browser's streaming download manager. */
export function startHostedDownload(ticket: HostedDownloadTicket, signal?: AbortSignal): void {
  const validPath = /^\/__codex_switch__\/files\/download\/[a-f0-9]{64}\/[a-zA-Z0-9._-]+$/;
  if (!validPath.test(ticket.downloadPath) || !ticket.filename || ticket.filename.length > 255
    || /[\\/\u0000-\u001f\u007f]/.test(ticket.filename)) {
    throw new Error(uiText('client.desktopMisc.fileTransferFailed'));
  }
  signal?.throwIfAborted();
  const anchor = document.createElement('a');
  anchor.href = ticket.downloadPath;
  anchor.download = ticket.filename;
  anchor.referrerPolicy = 'no-referrer';
  document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); }
}
