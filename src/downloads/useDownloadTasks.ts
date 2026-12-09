import { displayError, t } from '../i18n';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AuthSession } from '../types';
import { activeMailboxOwner, isCurrentSession, onSessionChange } from '../api/sessionStore';
import { mailboxOwner } from '../mailbox/localCache';
import { downloadManager, downloadOwner } from './manager';
import type { DownloadTask } from './types';
import { removeDownloads } from '../../vendor/shared/downloads/removeDownloads';
import { downloadedFileReferenceError } from '../../vendor/shared/chat/DownloadedFileContext';

export function useDownloadTasks(session: AuthSession) {
  const tasks = useSyncExternalStore(downloadManager.subscribe, downloadManager.snapshot);
  const connection = useSyncExternalStore(downloadManager.subscribe, downloadManager.connection);
  const initializationError = useSyncExternalStore(downloadManager.subscribe, downloadManager.error);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [deleting, setDeleting] = useState<DownloadTask[]>([]);
  const pending = useRef(false);
  const owner = downloadOwner(session);
  const mailOwner = mailboxOwner(session);
  const activeOwner = useSyncExternalStore(onSessionChange, activeMailboxOwner);
  const belongs = (task: DownloadTask) => task.source.owner === owner
    && (!task.mail || (activeOwner === mailOwner && task.mail.owner === mailOwner));
  const actionable = (task: DownloadTask) => belongs(task) && (!task.mail || isCurrentSession(session));
  useEffect(() => { void downloadManager.initialize(); }, []);

  const removeTasks = async () => {
    const targets = deleting.filter(actionable);
    if (pending.current || !targets.length) return;
    pending.current = true; setBusy(targets[0].id); setError('');
    try {
      const failed = await removeDownloads(targets.map(task => task.id), async id => {
        const task = targets.find(target => target.id === id);
        if (task && actionable(task)) await downloadManager.delete(id);
      });
      if (failed.length) setError(t('client.downloads.deleteFailed'));
      setDeleting([]);
    } finally { pending.current = false; setBusy(''); }
  };

  const run = async (task: DownloadTask, operation: 'action' | 'share' | (() => Promise<void>)) => {
    if (pending.current || !actionable(task)) return;
    pending.current = true;
    setBusy(task.id);
    setError('');
    try {
      if (typeof operation === 'function') await operation();
      else if (operation === 'share') await downloadManager.share(task);
      else if (task.status === 'completed') await downloadManager.open(task);
      else if (['queued', 'preparing', 'downloading', 'verifying', 'saving'].includes(task.status)) {
        await downloadManager.pause(task.id);
      }
      else await downloadManager.resume(task.id);
    } catch (error) {
      if (typeof operation === 'function') setError(displayError(downloadedFileReferenceError(error)));
      else setError(operation === 'share' ? t("client.downloads.couldNotShareTheFileCheckThatItIsStill")
        : task.status === 'completed' ? t('client.errorsCodexGui.couldNotOpenTheFileMakeSureAnAppThat')
        : task.mail ? t('client.mail.attachmentDownloadFailed') : task.website ? t('client.mobile.downloadFailedTryAgainLater')
          : task.source.attachment ? t('client.lounge.downloadFailed')
          : t("client.mobile.couldNotFinishCheckTheComputerConnectionPhoneStorageAnd"));
    } finally {
      pending.current = false;
      setBusy('');
    }
  };

  return {
    tasks: tasks.filter(task => belongs(task) && (!task.source.preview || task.exported))
      .sort((first, second) => second.createdAt - first.createdAt),
    connection: connection?.owner === owner ? connection : undefined,
    error: error || initializationError, busy, deleting: deleting.filter(belongs), setDeleting, run, removeTasks, owner,
  };
}
