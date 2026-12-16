import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useViewActive } from '../RetainedView';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { NoteLibrary } from './library';
import { currentCopy, currentNote, maxSyncMiB, type NoteRecord } from './model';
import { noteTitle } from './reconcile';
import { fitsTransfer } from './transfer';
import { useNoteFiles, type NoteFiles } from './useNoteFiles';

const refreshPeriod = 30_000;
const feedbackDuration = 2400;
const downloadFeedbackDuration = 5000;
export interface NoteDownloads { owner: string; open(): void }

function describe(row: NoteRecord, library: NoteLibrary) {
  const copy = currentCopy(row);
  const latest = row.remote?.revision;
  if (!library.signedIn) return t('client.notes.local');
  if (row.draft || row.outgoing) return t('client.notes.pending');
  if (!copy) return t('client.notes.remote', { version: latest ?? 0 });
  return t('client.notes.copy', { version: copy.revision });
}

function present(row: NoteRecord, library: NoteLibrary, formatter: Intl.DateTimeFormat) {
  const item = currentNote(row)!;
  return { id: row.id, title: noteTitle(item.title), date: formatter.format(item.modified),
    local: !!currentCopy(row), status: describe(row, library), selected: row.id === library.active };
}

function notice(library: NoteLibrary, row?: NoteRecord) {
  if (library.storageError) return t('client.notes.storage');
  if (library.notice === 'exported') return t('client.downloads.addedToDownloads');
  if (library.notice === 'downloadsFull') return t('client.downloads.browser.limit');
  if (library.notice === 'importLimit') return t('client.notes.importLimit', { size: maxSyncMiB });
  if (library.notice) return t('client.notes.' + library.notice);
  if (library.fetching) return t('client.notes.fetching');
  if (row?.draft && library.signedIn && !fitsTransfer(row.draft)) {
    return t('client.notes.tooLarge', { size: maxSyncMiB });
  }
  if (library.offline) return t('client.notes.offline');
  return '';
}

export function useNotes(library: NoteLibrary, onBack: () => void, platform: NoteFiles, downloads: NoteDownloads) {
  const active = useViewActive();
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  useSyncExternalStore(library.subscribe, library.snapshot);
  const [search, setSearch] = useState('');
  const files = useNoteFiles(library, active, {
    files: platform, owner: downloads.owner, clearSearch: () => setSearch(''),
  });
  const [deleting, setDeleting] = useState<string>();
  useEffect(() => {
    if (!active) return;
    void library.refresh();
    const timer = setInterval(() => {
      if (library.signedIn && !library.syncing && !library.fetching) void library.refresh();
    }, refreshPeriod);
    return () => clearInterval(timer);
  }, [library, active]);
  const message = library.notice;
  useEffect(() => {
    if (message !== 'copied' && message !== 'copyFailed' && message !== 'exported') return;
    const duration = message === 'exported' ? downloadFeedbackDuration : feedbackDuration;
    const timer = setTimeout(() => library.notify(), duration);
    return () => clearTimeout(timer);
  }, [library, message]);
  const row = library.selected;
  const copy = row && currentCopy(row);
  const formatter = useMemo(() => new Intl.DateTimeFormat(localeForLanguage(language), {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [language]);
  const entries = library.entries(search).map(note => present(note, library, formatter));
  const newer = row?.remote && copy && row.remote.revision > copy.revision
    ? t('client.notes.newer', { version: row.remote.revision }) : '';
  const status = library.saving ? t('client.notes.saving') : row && describe(row, library);
  const privacy = t(library.signedIn ? 'client.notes.privacy' : 'client.notes.localOnly');
  const back = () => {
    if (deleting) setDeleting(undefined);
    else if (library.active) library.leave();
    else onBack();
  };
  const copyText = async (write: (markdown: string) => Promise<unknown>, markdown = copy?.markdown) => {
    if (markdown === undefined || !active || deleting) return;
    try { await write(markdown); library.notify('copied'); }
    catch { library.notify('copyFailed'); }
  };
  const openDownloads = !library.storageError && (message === 'exported' || message === 'downloadsFull')
    ? () => { library.notify(); downloads.open(); } : undefined;
  const retry = async () => {
    library.notify();
    await library.refresh();
    const selected = library.selected;
    if (selected && (!currentCopy(selected) || (message === 'missing' && newer))) await library.latest();
  };
  return {
    active, language, entries, search, setSearch, row, copy, newer, status, privacy, back, copyText,
    retry, library, onBack, files, openDownloads,
    notice: notice(library, row),
    canRetry: library.storageError || (!message && library.offline) || message === 'missing' || message === 'invalid',
    dismissible: !!message && !library.storageError,
    deleting: active && !!deleting && deleting === row?.id,
    askDelete: () => setDeleting(row?.id),
    cancel: () => setDeleting(undefined),
    remove: () => { if (row && row.id === deleting) library.remove(); setDeleting(undefined); },
    create: () => { setSearch(''); library.create(); },
    deleteMessage: t(library.signedIn ? 'client.notes.confirmDelete' : 'client.notes.deleteLocal'),
  };
}

export type NotesView = ReturnType<typeof useNotes>;
