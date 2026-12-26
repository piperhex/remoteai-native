import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAgentDocument } from '../chat/discovery/agentContext';
import { useDiscoveryReference } from '../chat/DiscoveryReferences';
import { folderActions, folderMessage, type LibraryList } from '../library/actions';
import { useLibraryTree } from '../library/useLibraryTree';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import type { MapController } from './controller';
import { mapDocumentSource } from './documentSource';
import type { MapFileSession, MapSidebarHost } from './fileSession';
import type { MapLibrary } from './library';
import { mapReferenceFile } from './rmind';
import { mapError, useMapDialog } from './useMapDialog';

function status(file: MapController) {
  const { conflict, status } = file.state;
  if (conflict) return t('client.mindMap.fileConflict');
  if (!file.file.stored) return t(status === 'pending' ? 'client.mindMap.fileError' : 'client.projectBrowser.loading');
  if (status === 'tooLarge' || status === 'saveError') return t('client.mindMap.' + status);
  if (!file.options.exchange) return t('client.mindMap.local');
  return t(file.file.dirty ? 'client.mindMap.pending' : 'client.mindMap.synced');
}

function useMapNavigation(library: MapLibrary, active: boolean, hint: (key: string) => void, files?: MapFileSession) {
  const request = useRef(0);
  useEffect(() => {
    if (!active) return;
    void library.refresh();
    const timer = setInterval(() => {
      if (library.signedIn && !library.syncing) void library.refresh();
    }, 30_000);
    return () => { clearInterval(timer); request.current++; };
  }, [library, active]);
  const run = async (action: () => void, id?: string) => {
    const previous = library.current();
    const ticket = ++request.current;
    const current = () => ticket === request.current && library.current() === previous;
    if (id && previous?.file.id === id) return;
    try {
      if (id) await library.prepare(id, true);
      if (!current()) return;
      if (previous && files) await files.finishEditing();
      if (!current()) return;
      library.ensureSaved();
      action();
    } catch (error) { if (current()) hint(mapError(error)); }
  };
  return { run, open: (id: string) => run(() => library.open(id), id) };
}

export function useMapList(library: MapLibrary, active: boolean, onBack: () => void) {
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  useSyncExternalStore(library.subscribe, library.snapshot);
  const locale = localeForLanguage(language);
  const formatter = useMemo(() => new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [locale]);
  const [message, hint] = useState('');
  const [busy, setBusy] = useState(false);
  const [files, attach] = useState<MapFileSession>();
  const sidebar = useMemo<MapSidebarHost>(() => ({ attach, hint, busy: setBusy }), []);
  const current = library.current();
  const { run, open } = useMapNavigation(library, active, hint, files);
  const file = useMapDialog(library, active);
  const records = new Map(library.entries.map(entry => [entry.file.id!, entry]));
  const reference = useDiscoveryReference('mind-map', async (id: string, signal) => {
    const map = await library.prepare(id, true);
    if (signal.aborted) return;
    if (map === library.current()) await files?.finishEditing();
    if (signal.aborted || map.file.deleted || map.state.conflict) return;
    return { ...mapReferenceFile(map.tree, library.displayName(map) || t('client.mindMap.title')),
      source: mapDocumentSource(library, id) };
  });
  const entries = Array.from(records, ([id, item]) => {
    const modified = library.modified(item);
    return { id, title: library.displayName(item) || t('client.mindMap.title'), local: item.file.stored,
      selected: current === item, status: status(item), date: modified ? formatter.format(modified) : '' };
  });
  const ask = (...input: Parameters<typeof file.ask>) => run(() => file.ask(...input));
  const tree = useLibraryTree(library, entries, { active, locale, open, create: id => ask('create', undefined, id) });
  const dialog = file.dialog ?? tree.dialog;
  const createLabel = t('client.mindMap.newFrom');
  const importFile = { label: t('client.mindMap.importMap'), hint: t('client.mindMap.importMapHint'),
    run(parentId?: string) {
      tree.clear();
      if (files) void files.importFile(parentId);
      else hint('fileError');
    },
  };
  useEffect(() => {
    if (!message || message === 'exportingMap') return;
    const timeout = setTimeout(() => hint(''), 4600);
    return () => clearTimeout(timeout);
  }, [message]);
  const dismiss = () => { hint(''); library.notify(); };
  const back = () => {
    if (dialog) return dialog.cancel();
    void run(() => { library.back(); onBack(); });
  };
  const list: LibraryList = {
    kind: 'mind-map', active, tree, dialog, busy: busy || reference.busy, back, createLabel, importFile,
    selected: current?.file.id,
    loaded: library.loaded, loadingFailed: library.status === 'storage', offline: library.status === 'offlineFiles',
    title: t('client.mindMap.title'), searchLabel: t('client.mindMap.searchFiles'),
    empty: t('client.mindMap.emptyFiles'), select: t('client.mindMap.selectFile'),
    noResults: t('client.mindMap.noFilesFound'),
    hint: t(library.signedIn ? 'client.mindMap.fileSync' : 'client.mindMap.localOnly'),
    refresh: library.signedIn ? { label: t('client.mindMap.refreshFiles'), busy: library.syncing, run: () => {
      dismiss();
      void library.refresh();
    } } : undefined,
    actions({ kind, id }) {
      if (kind === 'folder') return folderActions(tree, id, { create: createLabel, importFile })
        .map(action => action.key === 'delete' ? { ...action, run: () => run(action.run) } : action);
      const row = records.get(id)!;
      const locked = !row.file.stored || row.state.conflict;
      return [
        ...reference.actions(id),
        { key: 'rename', label: t('client.mindMap.rename'), disabled: locked, run: () => ask('rename', row) },
        { key: 'duplicate', label: t('client.mindMap.duplicate'), disabled: !row.file.stored,
          run: () => ask('duplicate', row) },
        { key: 'export', label: t('client.mindMap.saveRmind'), disabled: !row.file.stored || !files,
          run: () => void files?.exportFile(id) },
        { key: 'delete', label: t('client.mindMap.deleteFile'), disabled: locked, run: () => ask('delete', row) },
      ];
    },
  };
  useAgentDocument(list, current && library.displayName(current), reference.attach);
  const issue = message || (!library.syncing && library.status);
  const messageText = issue === 'downloadsFull' ? t('client.downloads.browser.limit')
    : issue === 'exported' ? t('client.downloads.addedToDownloads') : issue ? t('client.mindMap.' + issue) : '';
  const notice = library.notice ? folderMessage(library.notice) : messageText;
  return { library, current, records, sidebar, files, list, notice, dismiss };
}

export type MapListView = ReturnType<typeof useMapList>;
