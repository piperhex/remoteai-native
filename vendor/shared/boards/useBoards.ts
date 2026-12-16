import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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
  useReplicaRefresh(library, active);
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<string>();
  const [reload, setReload] = useState(0);
  const editorKey = library.editorKey + ':' + reload;
  const row = library.selected;
  const copy = row && currentCopy(row);
  const formatter = useMemo(() => new Intl.DateTimeFormat(localeForLanguage(language), {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [language]);
  const entries = library.entries(search).map(item => {
    const current = currentEntry(item)!;
    return { id: item.id, title: boardFormat.title(current.title), status: status(item, library),
      date: formatter.format(current.modified), local: !!currentCopy(item) };
  });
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
    if (deleting) setDeleting(undefined);
    else if (library.active) library.leave();
    else onBack();
  };
  return {
    library, active, language, row, copy, newer, entries, search, setSearch, retry, back,
    editorKey,
    notice: warning(library),
    canRetry: !library.fetching && (library.storageError || library.offline
      || library.notice === 'missing' || library.notice === 'invalid'),
    dismissible: !library.storageError && (library.notice === 'conflict' || library.notice === 'changed'),
    status: library.saving ? t('client.boards.saving') : row && status(row, library),
    privacy: t(library.signedIn ? 'client.boards.privacy' : 'client.boards.localOnly'),
    create: () => { setSearch(''); library.create(); },
    deleting: active && !!deleting && deleting === row?.id,
    askDelete: () => setDeleting(row?.id),
    cancel: () => setDeleting(undefined),
    remove: () => { if (row && row.id === deleting) library.remove(); setDeleting(undefined); },
    deleteMessage: t(library.signedIn ? 'client.boards.confirmDelete' : 'client.boards.deleteLocal'),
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
