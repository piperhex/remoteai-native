import { useEffect, useState } from 'react';
import { displayText as t } from '../localization/messages';
import type { NoteLibrary } from './library';
import { cleanTitle, currentCopy, currentNote, type NoteRecord } from './model';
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

// Publishing a draft while a dialog is open can acknowledge the same content under a new revision.
function sameTarget(target: NoteRecord, latest?: NoteRecord) {
  if (!latest) return false;
  const before = currentNote(target)!;
  const after = currentNote(latest)!;
  if (before === after) return true;
  if (noteTitle(before.title) !== noteTitle(after.title)) return false;
  if ('versionKey' in before) return 'versionKey' in after && before.revision === after.revision;
  const copy = currentCopy(latest);
  return before.salt === copy?.salt && copy.revision === after.revision;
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
  const dialog = {
    deleting, title, value, busy, disabled, cancel, confirm,
    change: (name: string) => setRequest({ ...request, value: cleanTitle(name), failed: false }),
    heading: t(deleting ? 'client.notes.delete' : 'client.projectExplorer.rename'),
    submit: t(deleting ? 'client.notes.delete' : 'client.projectBrowser.save'),
    message: t(library.signedIn ? 'client.notes.confirmDelete' : 'client.notes.deleteLocal'),
    error: failed ? t('client.mobile.couldNotUpdateTryAgainLater') : undefined,
  };
  return { ask, dialog };
}
