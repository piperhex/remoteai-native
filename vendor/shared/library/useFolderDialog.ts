import { useEffect, useState } from 'react';
import { displayText as t } from '../localization/messages';
import { cleanTitle } from '../replicas/model';
import type { FolderOwner, FolderRemoval, LibraryDialogModel } from './actions';
import { rootFolder, type LibraryFolder, type TreeItem } from './tree';
import type { FolderChoice, TreeRow } from './treeRows';

type Request =
  | { type: 'create'; parentId: string }
  | { type: 'rename'; folder: LibraryFolder }
  | { type: 'delete'; snapshot: FolderRemoval }
  | { type: 'move'; item: TreeItem; title: string; parentId: string };

function nameDialog(library: FolderOwner, request: Extract<Request, { type: 'create' | 'rename' }>,
  value: string, callbacks: { cancel(): void; change(name: string): void; created(): void }): LibraryDialogModel {
  const folders = library.folders;
  const target = request.type === 'rename' ? request.folder : undefined;
  const parentId = request.type === 'create' ? request.parentId : request.folder.parentId;
  const duplicate = folders.index.duplicate(parentId, value, target?.id);
  const disabled = duplicate || !value.trim() || value.trim() === target?.title;
  return {
    title: target?.title ?? '', value, disabled, label: t('client.notes.folderName'),
    heading: t(target ? 'client.projectExplorer.rename' : 'client.notes.createFolder'),
    submit: t('client.projectBrowser.save'), error: duplicate ? t('client.notes.folderExists') : undefined,
    cancel: callbacks.cancel, change: text => callbacks.change(cleanTitle(text)),
    confirm() {
      if (disabled) return;
      if (target) {
        const current = folders.index.folders.get(target.id);
        if (current?.title !== target.title || current.parentId !== parentId || !folders.rename(target.id, value)) {
          library.folders.changedElsewhere();
        }
      } else if (folders.create(value, parentId)) callbacks.created();
      else library.folders.changedElsewhere();
      callbacks.cancel();
    },
  };
}

function moveDialog(library: FolderOwner, request: Extract<Request, { type: 'move' }>, choices: FolderChoice[],
  state: { value: string; cancel(): void; change(id: string): void }): LibraryDialogModel {
  const { item, title, parentId } = request;
  const index = library.folders.index;
  const options = [{ id: rootFolder, title: t('client.notes.root'), depth: 0 }, ...choices];
  const disabled = !index.canMove(item, state.value);
  return {
    ...state, title, disabled, heading: t('client.notes.moveTo'), submit: t('client.notes.move'),
    label: t('client.notes.moveTo'), choices: options.filter(option => index.canMove(item, option.id)),
    confirm() {
      if (disabled) return;
      if (index.parent(item) !== parentId || !library.move(item, state.value)) library.folders.changedElsewhere();
      state.cancel();
    },
  };
}

export function useFolderDialog(library: FolderOwner, active: boolean, choices: FolderChoice[], created: () => void) {
  const [request, setRequest] = useState<Request>();
  const [value, change] = useState('');
  const cancel = () => setRequest(undefined);
  useEffect(() => { setRequest(undefined); }, [active, library]);
  const askFolder = (type: 'create' | 'rename' | 'delete', id = rootFolder) => {
    if (!active || request) return;
    const folder = library.folders.index.folders.get(id);
    if (id && !folder) return;
    if (type === 'create') {
      change('');
      setRequest({ type, parentId: id });
    } else if (type === 'rename' && folder) {
      change(folder.title);
      setRequest({ type, folder });
    } else if (type === 'delete') {
      const snapshot = library.folderRemoval(id);
      if (snapshot) setRequest({ type, snapshot });
    }
  };
  const askMove = (item: TreeRow) => {
    if (!active || request) return;
    const parentId = library.folders.index.parent(item);
    change(parentId);
    setRequest({ type: 'move', item, title: item.title, parentId });
  };
  let dialog: LibraryDialogModel | undefined;
  if (active && request) {
    if (request.type === 'move') dialog = moveDialog(library, request, choices, { value, change, cancel });
    else if (request.type === 'delete') {
      const { snapshot } = request;
      const heading = t('client.notes.deleteFolder');
      dialog = {
        heading, submit: heading, title: snapshot.title, deleting: true, label: heading, value: '',
        disabled: false, cancel, change, confirm: () => { snapshot.remove(); cancel(); },
        message: snapshot.message ?? t(library.signedIn
          ? 'client.library.deleteSyncedContents' : 'client.library.deleteContents'),
      };
    } else dialog = nameDialog(library, request, value, { change, cancel, created });
  }
  return { askFolder, askMove, dialog };
}
