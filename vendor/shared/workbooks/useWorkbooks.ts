import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useViewActive } from '../RetainedView';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { useReplicaRefresh } from '../replicas/useRefresh';
import { maxWorkbookMiB, outdated, type WorkbookInfo } from './model';
import type { WorkbookLibrary } from './library';
import type { EditorEvent, WorkbookAction } from './protocol';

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
  const message = issue ? t('client.workbooks.' + issue, { size: maxWorkbookMiB })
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
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog>();
  const [name, setName] = useState('');
  const [exported, setExported] = useState(false);
  const cancel = () => setDialog(undefined);
  const current = library.current;
  useReplicaRefresh(library, active);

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
  const query = search.trim().toLocaleLowerCase();
  const rows = library.rows.filter(row => row.name.toLocaleLowerCase().includes(query));
  const notice = useNotice(library, exported, () => setExported(false));
  const status = (row: WorkbookInfo) => t('client.workbooks.' + fileStatus(library, row));
  const privacy = library.signedIn ? t('client.workbooks.privacy') : t('client.workbooks.localOnly');
  const hint = library.offline ? t('client.workbooks.offline') : privacy;
  const deletePrompt = dialog?.type === 'delete'
    ? t(library.signedIn ? 'client.workbooks.confirmSyncedDelete' : 'client.workbooks.confirmDelete',
      { name: dialog.info.name }) : '';
  const back = () => {
    if (library.fetching) library.cancelFetch();
    else if (dialog) cancel();
    else if (current) void library.leave();
    else onBack();
  };
  const run = (action: WorkbookAction, info = current) => {
    if (!active || library.locked) return;
    if (action === 'back') return back();
    if (action === 'create' || action === 'import') {
      setSearch('');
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

  const confirm = () => {
    if (dialog?.type === 'delete') void library.remove(dialog.info);
    if (dialog?.type === 'rename') void library.rename(dialog.info, name);
    cancel();
  };
  const receive = (event: Exclude<EditorEvent, { type: 'ready' }>) => {
    if (event.key !== library.session?.key) return;
    if (event.type === 'action') {
      if (!dialog) run(event.action);
    } else library.receive(event);
  };
  return { library, language, active, rows, date, current, search, setSearch, run, receive, ...notice,
    hint, status, deletePrompt,
    dialog, cancel, name, setName, confirm, back, onBack };
}

export type WorkbookView = ReturnType<typeof useWorkbooks>;
