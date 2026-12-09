import { activeMailboxOwner } from '../api/sessionStore';
import type { DownloadTask } from './types';

export function assertMailDownloadAccess(task: Pick<DownloadTask, 'mail'>) {
  if (task.mail && task.mail.owner !== activeMailboxOwner()) throw new Error('client.mail.attachmentDownloadFailed');
}
