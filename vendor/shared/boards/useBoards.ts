import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAgentDocument } from '../chat/discovery/agentContext';
import { useDiscoveryReference } from '../chat/DiscoveryReferences';
import { folderActions, folderMessage, type LibraryList } from '../library/actions';
import { isFolderNotice } from '../library/folders';
import { useLibraryTree } from '../library/useLibraryTree';
import { useReplicaDialog } from '../replicas/useReplicaDialog';
import { useViewActive } from '../RetainedView';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { currentCopy, currentEntry, maxSyncMiB } from '../replicas/model';
import { fitsTransfer } from '../replicas/transfer';
import { useReplicaRefresh } from '../replicas/useRefresh';
import { boardFormat, type BoardLibrary, type BoardRecord } from './library';

function status(row: BoardRecord, library: BoardLibrary) {
  const copy = currentCopy(row);
  if (!library.signedIn) return t('client.boards.local');
  if (row.draft || row.outgoing) return t('client.boards.pending');
  if (!copy) return t('client.boards.remote', { version: row.remote?.revision ?? 0 });
  return t('client.boards.copy', { version: copy.revision });
}

function warning(library: BoardLibrary) {
  if (library.storageError) return t('client.boards.storage');
  if (library.fetching) return t('client.boards.fetching');
  if (library.notice === 'renameFailed') return t('client.mobile.couldNotUpdateTryAgainLater');
  if (library.notice && isFolderNotice(library.notice)) return folderMessage(library.notice);
  if (library.notice) return t('client.boards.' + library.notice);
  const draft = library.selected?.draft;
  if (library.signedIn && draft && !fitsTransfer(draft, boardFormat)) {
    return t('client.boards.tooLarge', { size: maxSyncMiB });
  }
  return library.offline ? t('client.boards.offline') : '';
}

export function useBoards(library: BoardLibrary, onBack: () => void) {
  const active = useViewActive();
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  useSyncExternalStore(library.subscribe, library.snapshot);
  useReplicaRefresh(library, active, 'boards');
  const file = useReplicaDialog(library, active, 'boards');
  const [reload, setReload] = useState(0);
  const editorKey = library.editorKey + ':' + reload;
  const row = library.selected;
  const copy = row && currentCopy(row);
  const formatter = useMemo(() => new Intl.DateTimeFormat(localeForLanguage(language), {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [language]);
  const entries = library.entries().map(item => {
    const current = currentEntry(item)!;
    return { id: item.id, title: boardFormat.title(current.title), status: status(item, library),
      selected: item.id === row?.id,
      date: formatter.format(current.modified), local: !!currentCopy(item) };
  });
  const tree = useLibraryTree(library, entries, {
    active, locale: localeForLanguage(language), create: id => library.createIn(id), open: id => void library.open(id),
  });
  const dialog = file.dialog ?? tree.dialog;
  const newer = row?.remote && copy && row.remote.revision > copy.revision
    ? t('client.boards.newer', { version: row.remote.revision }) : '';
  const retry = async () => {
    const key = library.editorKey;
    const issue = library.notice;
    library.notify();
    await library.refresh();
    if (key !== library.editorKey || !library.selected) return;
    if (issue === 'invalid') setReload(value => value + 1);
    if (!currentCopy(library.selected) || (issue === 'missing' && newer)) await library.latest();
  };
  const back = () => {
    if (dialog) dialog.cancel();
    else if (library.active) library.leave();
    else onBack();
  };
  const createLabel = t('client.boards.create');
  const reference = useDiscoveryReference('boards', async (id: string, signal) => {
    const board = await library.copyForExport(id, signal);
    if (!board) return;
    const title = boardFormat.title(board.title).replace(/[\\/]/g, '_').replace(/\.excalidraw$/i, '');
    return { name: title + '.excalidraw', bytes: board.scene, source: library.documentSource(id) };
  });
  const list: LibraryList = {
    tree, dialog, kind: 'boards', active, busy: reference.busy,
    loaded: library.loaded, loadingFailed: library.storageError,
    title: t('client.boards.title'), selected: row?.id, searchLabel: t('client.boards.search'),
    noResults: t('client.boards.noResults'), empty: t('client.boards.empty'), select: t('client.boards.select'),
    createLabel, hint: t(library.signedIn ? 'client.boards.privacy' : 'client.boards.localOnly'), back: onBack,
    refresh: library.signedIn || library.storageError ? {
      label: t('client.boards.refresh'), busy: library.syncing || library.fetching, run: retry,
    } : undefined,
    actions: ({ kind, id }) => kind === 'folder' ? folderActions(tree, id, { create: createLabel }) : [
      ...reference.actions(id),
      { key: 'rename', label: t('client.projectExplorer.rename'), run: () => file.ask('rename', id) },
      { key: 'delete', label: t('client.boards.delete'), run: () => file.ask('delete', id) },
    ],
  };
  useAgentDocument(list, entries.find(entry => entry.selected)?.title, reference.attach);
  return {
    library, active, language, row, copy, newer, retry, back, editorKey, list, dialog,
    notice: warning(library),
    canRetry: !library.fetching && (library.storageError || library.offline
      || library.notice === 'missing' || library.notice === 'invalid'),
    dismissible: !library.storageError && !!library.notice,
    status: library.saving ? t('client.boards.saving') : row && status(row, library),
    askDelete: () => { if (row) file.ask('delete', row.id); },
  };
}

export type BoardsView = ReturnType<typeof useBoards>;

// Script load failures in a sandbox or a stopped WebView can otherwise leave an endless spinner.
export function useBoardLoading(library: BoardLibrary) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const key = library.editorKey;
    const timeout = setTimeout(() => {
      if (key === library.editorKey && !library.notice) library.notify('invalid');
    }, 30_000);
    return () => clearTimeout(timeout);
  }, [library, loaded]);
  return [loaded, setLoaded] as const;
}
