import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAgentDocument } from '../chat/discovery/agentContext';
import { useDiscoveryReference } from '../chat/DiscoveryReferences';
import { folderActions, folderMessage, type LibraryDialogModel, type LibraryList } from '../library/actions';
import { isFolderNotice } from '../library/folders';
import { useLibraryTree } from '../library/useLibraryTree';
import { useViewActive } from '../RetainedView';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { useReplicaRefresh } from '../replicas/useRefresh';
import { maxNameLength, maxWorkbookMiB, outdated, workbookName, type WorkbookInfo } from './model';
import type { WorkbookLibrary } from './library';
import type { EditorEvent, WorkbookAction } from './protocol';
import { isRecent } from './recent';
import { useRecentTree } from './useRecentTree';

type Dialog = { type: 'rename' | 'delete'; info: WorkbookInfo };

function fileStatus(library: WorkbookLibrary, row: WorkbookInfo) {
  if (library.current?.id === row.id && library.saving) return 'saving';
  if (!library.signedIn) return 'saved';
  if (!row.sync || row.sync.pending) return 'pending';
  if (outdated(row)) return 'updateAvailable';
  return row.sync.local ? 'local' : 'remote';
}

function useNotice(library: WorkbookLibrary, exported: boolean, clear: () => void) {
  const [dismissed, setDismissed] = useState<string>();
  const stale = library.stale;
  const key = library.session?.key + ':' + stale;
  const issue = library.fetching ? 'fetching' : library.issue ?? (dismissed !== key ? stale : undefined);
  const message = issue && isFolderNotice(issue) ? folderMessage(issue)
    : issue ? t('client.workbooks.' + issue, { size: maxWorkbookMiB })
    : exported ? t('client.downloads.addedToDownloads') : '';
  const dismiss = () => {
    if (library.fetching) return library.cancelFetch();
    if (issue === stale) setDismissed(key);
    clear();
    library.notify();
  };
  const retry = issue && ['saveFailed', 'loadFailed', 'missing', 'invalid'].includes(issue);
  const action = issue === 'newer' ? () => library.open(library.current!.id, true)
    : retry ? () => library.retry() : undefined;
  const label = issue === 'newer' ? t('client.workbooks.latest') : t('client.workbooks.retry');
  return { message, dismiss, action, label };
}

export function useWorkbooks(library: WorkbookLibrary, onBack: () => void) {
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  const active = useViewActive();
  useSyncExternalStore(library.subscribe, library.snapshot);
  const [request, setDialog] = useState<Dialog>();
  const [name, setName] = useState('');
  const [exported, setExported] = useState(false);
  const cancel = () => setDialog(undefined);
  const current = library.current;
  useReplicaRefresh(library, active, 'workbooks');

  const opening = library.session && !library.session.ready ? library.session.key : undefined;
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => {
      if (library.session?.key === opening && !library.session.ready) library.editorFailed();
    }, 60_000);
    return () => clearTimeout(timer);
  }, [library, opening]);

  useEffect(() => {
    if (!active) {
      library.cancelFetch();
      setDialog(undefined);
      void library.flush();
    }
  }, [library, active]);

  useEffect(() => {
    if (!exported) return;
    const timer = setTimeout(() => setExported(false), 3500);
    return () => clearTimeout(timer);
  }, [exported]);

  const date = useMemo(() => new Intl.DateTimeFormat(localeForLanguage(language), {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [language]);
  const base = useLibraryTree(library, library.rows.map(row => ({
    id: row.id, title: row.name, date: date.format(row.updated), selected: row.id === current?.id,
    local: !library.signedIn || !!row.sync?.local || !row.sync?.remote,
    status: t('client.workbooks.' + fileStatus(library, row)),
  })), { active, locale: localeForLanguage(language), create: id => void library.create(id),
    open: id => void library.open(id) });
  const recent = useRecentTree(library, base, date, active);
  const reference = useDiscoveryReference('workbooks', async (id: string) => {
    const copy = await library.copyForReference(id);
    if (!copy || isRecent(id)) return copy;
    return { ...copy, source: library.documentSource(id) };
  });
  const { tree } = recent;
  const notice = useNotice(library, exported, () => setExported(false));
  const privacy = library.signedIn ? t('client.workbooks.privacy') : t('client.workbooks.localOnly');
  const showRecentHint = current ? isRecent(current.id) : !!library.recents?.rows.length && !library.rows.length;
  const hint = showRecentHint ? t('client.workbooks.recentHint')
    : library.offline ? t('client.workbooks.offline') : privacy;
  const deleting = request?.type === 'delete';
  const disabled = !deleting && !workbookName(name);
  const dialog: LibraryDialogModel | undefined = request ? {
    title: '', value: name, label: t('client.workbooks.name'), deleting, disabled, cancel,
    heading: t(deleting ? 'client.workbooks.delete' : 'client.workbooks.rename'),
    submit: t(deleting ? 'client.workbooks.delete' : 'client.workbooks.save'),
    message: t(library.signedIn ? 'client.workbooks.confirmSyncedDelete' : 'client.workbooks.confirmDelete',
      { name: request.info.name }),
    change: value => setName(value.slice(0, maxNameLength)),
    confirm() {
      if (disabled || library.locked) return;
      if (deleting) void library.remove(request.info);
      else void library.rename(request.info, name);
      cancel();
    },
  } : recent.dialog ?? tree.dialog;
  const back = () => {
    if (library.fetching) library.cancelFetch();
    else if (dialog) dialog.cancel();
    else if (current) void library.leave();
    else onBack();
  };
  const run = (action: WorkbookAction, info = current) => {
    if (!active || library.locked) return;
    if (action === 'back') return back();
    if (info && isRecent(info.id)) {
      if (action === 'saveCopy') void library.saveRecentCopy();
      if (action === 'export') void library.exportFile(info.id).then(setExported);
      return;
    }
    if (action === 'create' || action === 'import') {
      tree.clear();
      void (action === 'create' ? library.create() : library.importFile());
      return;
    }
    if (!info) return;
    if (action === 'export') void library.exportFile(info.id).then(setExported);
    if (action === 'save') void library.flush();
    if (action === 'rename' || action === 'delete') {
      setName(info.name);
      setDialog({ type: action, info });
    }
  };

  const receive = (event: Exclude<EditorEvent, { type: 'ready' }>) => {
    if (event.key !== library.session?.key) return;
    if (event.type === 'action') {
      if (!dialog) run(event.action);
    } else library.receive(event);
  };
  const importFile = { label: t('client.workbooks.import'), run(parentId?: string) {
    tree.clear();
    void library.importFile(undefined, parentId);
  } };
  const createLabel = t('client.workbooks.create');
  const records = new Map(library.rows.map(row => [row.id, row]));
  const list: LibraryList = {
    tree, dialog, kind: 'workbooks', active, busy: library.locked || reference.busy, loaded: library.loaded,
    loadingFailed: !!library.issue, offline: library.offline, hint, selected: current?.id, createLabel, importFile,
    title: t('client.workbooks.title'), searchLabel: t('client.workbooks.search'),
    empty: t('client.workbooks.empty'), noResults: t('client.workbooks.noResults'),
    select: t('client.workbooks.select'),
    back: () => current ? void library.leave(onBack) : onBack(),
    refresh: library.signedIn ? {
      label: t('client.workbooks.refresh'), busy: library.syncing || library.fetching,
      run: () => void library.refresh(),
    } : undefined,
    actions({ kind, id }) {
      if (isRecent(id)) {
        const actions = recent.actions(id);
        return kind === 'folder' ? actions : [...reference.actions(id), ...actions];
      }
      if (kind === 'folder') return folderActions(tree, id, { create: createLabel, importFile });
      const row = records.get(id)!;
      const actions = (['rename', 'import', 'export', 'delete'] as const).map(key => ({
        key, label: t('client.workbooks.' + key), run: () => run(key, row),
      }));
      return [...reference.actions(id), ...actions];
    },
  };
  useAgentDocument(list, current?.name, reference.attach, !!current && isRecent(current.id));
  return { library, language, active, current, receive, ...notice, list, dialog, back };
}

export type WorkbookView = ReturnType<typeof useWorkbooks>;
