import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useViewActive } from '../RetainedView';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { maxWorkbookMiB, type WorkbookInfo } from './model';
import type { WorkbookLibrary } from './library';
import type { EditorEvent, WorkbookAction } from './protocol';

type Dialog = { type: 'rename' | 'delete'; info: WorkbookInfo };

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

  const opening = library.session && !library.session.ready ? library.session.key : undefined;
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => {
      if (library.session?.key === opening && !library.session.ready) library.editorFailed();
    }, 60_000);
    return () => clearTimeout(timer);
  }, [library, opening]);

  useEffect(() => {
    if (active) void library.refresh();
    else {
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
  const message = library.issue ? t('client.workbooks.' + library.issue, { size: maxWorkbookMiB })
    : exported ? t('client.downloads.addedToDownloads') : '';
  const dismiss = () => { setExported(false); library.notify(); };
  const back = () => {
    if (dialog) cancel();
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
  return { library, language, active, rows, date, current, search, setSearch, run, receive, message, dismiss,
    dialog, cancel, name, setName, confirm, back, onBack };
}

export type WorkbookView = ReturnType<typeof useWorkbooks>;
