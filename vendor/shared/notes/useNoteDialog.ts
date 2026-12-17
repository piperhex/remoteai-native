import { useEffect, useState } from 'react';
import { displayText as t } from '../localization/messages';
import { sameTarget, type NoteLibrary } from './library';
import { cleanTitle, currentNote, type NoteRecord } from './model';
import type { FolderChoice } from './treeRows';
import { noteTitle } from './reconcile';

type Action = 'rename' | 'delete';
interface Request {
  type: Action;
  target: NoteRecord;
  title: string;
  value: string;
  busy?: boolean;
  failed?: boolean;
}

export interface NoteDialogModel {
  title: string;
  value: string;
  label: string;
  heading: string;
  submit: string;
  deleting?: boolean;
  busy?: boolean;
  disabled: boolean;
  message?: string;
  error?: string;
  choices?: FolderChoice[];
  change(value: string): void;
  confirm(): void;
  cancel(): void;
}

export function useNoteDialog(library: NoteLibrary, active: boolean) {
  const [request, setRequest] = useState<Request>();
  useEffect(() => { setRequest(undefined); }, [active, library]);

  const ask = (type: Action, id: string) => {
    const target = library.record(id);
    if (!active || !target || request) return;
    const title = noteTitle(currentNote(target)!.title);
    setRequest({ type, target, title, value: title });
  };
  if (!request || !active) return { ask };
  const { type, target, title, value, busy, failed } = request;
  const deleting = type === 'delete';
  const disabled = !!busy || (!deleting && (!value.trim() || value.trim() === title));
  const cancel = () => { if (!busy) setRequest(undefined); };
  const confirm = async () => {
    if (disabled) return;
    if (!sameTarget(target, library.record(target.id))) {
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
  const dialog: NoteDialogModel = {
    deleting, title, value, busy, disabled, cancel, confirm, label: t('client.notes.titleHint'),
    change: (name: string) => setRequest({ ...request, value: cleanTitle(name), failed: false }),
    heading: t(deleting ? 'client.notes.delete' : 'client.projectExplorer.rename'),
    submit: t(deleting ? 'client.notes.delete' : 'client.projectBrowser.save'),
    message: t(library.signedIn ? 'client.notes.confirmDelete' : 'client.notes.deleteLocal'),
    error: failed ? t('client.mobile.couldNotUpdateTryAgainLater') : undefined,
  };
  return { ask, dialog };
}
