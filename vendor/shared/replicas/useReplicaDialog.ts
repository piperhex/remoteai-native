import { useEffect, useState } from 'react';
import { displayText as t } from '../localization/messages';
import type { ReplicaLibrary } from './library';
import { cleanTitle, type ReplicaOptions, type ReplicaRecord } from './model';
import type { LibraryDialogModel } from '../library/actions';

type Action = 'rename' | 'delete';
interface Request<Body> {
  type: Action;
  target: ReplicaRecord<Body>;
  title: string;
  value: string;
  busy?: boolean;
  failed?: boolean;
}

export function useReplicaDialog<Body extends object, Options extends ReplicaOptions<Body>, ActionName extends string>(
  library: ReplicaLibrary<Body, Options, ActionName>, active: boolean, kind: 'notes' | 'boards') {
  const label = (key: string) => t('client.' + kind + '.' + key);
  const [request, setRequest] = useState<Request<Body>>();
  useEffect(() => { setRequest(undefined); }, [active, library]);

  const ask = (type: Action, id: string) => {
    const target = library.record(id);
    if (!active || !target || request) return;
    const title = library.displayName(target);
    setRequest({ type, target, title, value: title });
  };
  if (!request || !active) return { ask };
  const { type, target, title, value, busy, failed } = request;
  const deleting = type === 'delete';
  const disabled = !!busy || (!deleting && (!value.trim() || value.trim() === title));
  const cancel = () => { if (!busy) setRequest(undefined); };
  const confirm = async () => {
    if (disabled) return;
    if (!library.sameTarget(target, library.record(target.id))) {
      library.notify(deleting ? 'changed' : 'renameFailed');
      return cancel();
    }
    if (deleting) {
      library.remove(target.id);
      return cancel();
    }
    const pending = { ...request, busy: true, failed: false };
    setRequest(pending);
    try {
      if (!await library.renameEntry(target.id, value)) library.notify('renameFailed');
      setRequest(current => current === pending ? undefined : current);
    } catch {
      setRequest(current => current === pending ? { ...request, failed: true } : current);
    }
  };
  const dialog: LibraryDialogModel = {
    deleting, title, value, busy, disabled, cancel, confirm, label: label('titleHint'),
    change: (name: string) => setRequest({ ...request, value: cleanTitle(name), failed: false }),
    heading: deleting ? label('delete') : t('client.projectExplorer.rename'),
    submit: deleting ? label('delete') : t('client.projectBrowser.save'),
    message: label(library.signedIn ? 'confirmDelete' : 'deleteLocal'),
    error: failed ? t('client.mobile.couldNotUpdateTryAgainLater') : undefined,
  };
  return { ask, dialog };
}
