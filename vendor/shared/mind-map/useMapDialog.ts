import { useEffect, useState } from 'react';
import type { LibraryDialogModel } from '../library/actions';
import { displayText as t } from '../localization/messages';
import type { MapController } from './controller';
import { availableName } from './fileSession';
import { validMapName, type MapLibrary } from './library';

type Action = 'rename' | 'create' | 'duplicate' | 'delete';
interface Request {
  action: Action;
  file?: MapController;
  parentId?: string;
  title: string;
  value: string;
  error?: string;
}

const headings = { create: 'newFrom', duplicate: 'duplicate', rename: 'rename', delete: 'deleteFile' };
const buttons = { create: 'createFile', duplicate: 'createFile', rename: 'save', delete: 'delete' };

export function mapError(error: unknown) {
  return error instanceof Error && error.message === 'client.mindMap.unsavedMap' ? 'unsavedMap' : 'fileError';
}

export function useMapDialog(library: MapLibrary, active: boolean) {
  const [request, setRequest] = useState<Request>();
  useEffect(() => { setRequest(undefined); }, [library, active]);
  const cancel = () => setRequest(undefined);
  const nameOf = (file: MapController) => library.displayName(file) || t('client.mindMap.title');
  const ask = (action: Action, file?: MapController, parentId?: string) => {
    if (request || !active) return;
    const title = file ? nameOf(file) : t('client.mindMap.defaultFile');
    const value = action === 'create' || action === 'duplicate' ? availableName({ text: t, library }, title) : title;
    setRequest({ action, title, value, file, parentId });
  };
  if (!request || !active) return { ask };
  const { title, action, file, parentId, value, error } = request;
  const deleting = action === 'delete';
  const name = value.trim();
  const duplicate = !deleting && library.entries.some(other => other !== file && nameOf(other) === name
    || action === 'duplicate' && other === file && name === title);
  const disabled = !deleting && (!validMapName(name) || duplicate || action === 'rename' && name === title);
  const dialog: LibraryDialogModel = {
    title, deleting, value, cancel, disabled, label: t('client.mindMap.fileName'),
    heading: t('client.mindMap.' + headings[action]), submit: t('client.mindMap.' + buttons[action]),
    message: t('client.mindMap.confirmDeleteFile'),
    error: duplicate ? t('client.mindMap.nameTaken') : error && t('client.mindMap.' + error),
    change: input => setRequest({ ...request, value: input.slice(0, 128), error: undefined }),
    confirm() {
      if (disabled) return;
      if (file && (!library.entries.includes(file) || nameOf(file) !== title)) {
        library.notify('folderChanged');
        return cancel();
      }
      try {
        if (action === 'create') library.create(name, undefined, parentId);
        else if (action === 'duplicate') library.create(name, file!.file.id);
        else library.change(file!.file.id!, deleting ? undefined : name);
        cancel();
      } catch (error) { setRequest({ ...request, error: mapError(error) }); }
    },
  };
  return { ask, dialog };
}
