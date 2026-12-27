import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useViewActive } from '../RetainedView';
import { useAgentDocument, usePresentationAssistant } from '../chat/discovery/agentContext';
import { useDiscoveryReference } from '../chat/DiscoveryReferences';
import { folderActions, folderMessage, type LibraryAction, type LibraryDialogModel, type LibraryList }
  from '../library/actions';
import { isFolderNotice } from '../library/folders';
import { useLibraryTree } from '../library/useLibraryTree';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { localeForLanguage } from '../localization/language';
import { displayText as t } from '../localization/messages';
import { presentationMiB } from './files';
import { presentationName, type PresentationLibrary } from './library';
import type { PresentationInfo } from './store';

interface Options {
  onBack(): void;
  pick(): Promise<{ name: string; bytes: Uint8Array } | undefined>;
  saveCopy(name: string, bytes: Uint8Array): Promise<boolean>;
  /** A desktop user can select another row while an edit is still pending. */
  guard?(proceed: () => void): void;
  exportCurrent?(): void;
  flush?(): Promise<boolean>;
  dirty?: boolean;
  saving?: boolean;
}

type Request = { row: PresentationInfo; deleting: boolean };

function useFileDialog(library: PresentationLibrary, active: boolean) {
  const [request, setRequest] = useState<Request>();
  const [name, change] = useState('');
  const cancel = () => setRequest(undefined);
  useEffect(cancel, [active, library]);
  function ask(id: string, deleting: boolean) {
    const row = library.rows.find(item => item.id === id);
    if (!row || library.busy) return;
    change(row.name);
    setRequest({ row, deleting });
  }
  if (!request || !active) return { ask };
  const { deleting, row } = request;
  const clean = presentationName(name, row.name);
  const disabled = !deleting && (!clean || clean === row.name);
  const dialog: LibraryDialogModel = {
    title: '', label: t('client.presentations.name'), value: name, deleting, disabled, cancel,
    heading: t(deleting ? 'client.projectExplorer.delete' : 'client.projectExplorer.rename'),
    submit: t(deleting ? 'client.projectExplorer.delete' : 'client.presentations.save'),
    message: t('client.presentations.confirmDelete', { name: row.name }),
    change: value => change(value.slice(0, 255)),
    confirm() {
      if (disabled || library.busy) return;
      if (deleting) void library.remove(row);
      else void library.rename(row, name);
      cancel();
    },
  };
  return { ask, dialog };
}

function useFiles(library: PresentationLibrary, options: Options, active: boolean) {
  const [pending, setPending] = useState(false);
  const visit = useRef<symbol | undefined>(undefined);
  useEffect(() => {
    setPending(false);
    if (!active) return;
    visit.current = Symbol();
    void library.refresh();
    return () => { visit.current = undefined; };
  }, [library, active]);
  // An open picker or a save prompt can outlive a switch to another page, account or deck.
  function checkpoint() {
    const token = visit.current;
    const id = library.current?.info.id;
    return () => !!token && token === visit.current && library.current?.info.id === id;
  }
  function guard(proceed: () => void) {
    if (!visit.current || library.busy) return;
    const current = checkpoint();
    if (library.current && options.guard) options.guard(() => { if (current() && !library.busy) proceed(); });
    else proceed();
  }
  async function importFile(parentId?: string) {
    const current = checkpoint();
    const token = visit.current;
    setPending(true);
    try {
      const file = await options.pick();
      if (file && current()) guard(() => void library.importFile(file.name, file.bytes, parentId));
    } catch (error) {
      if (current()) library.notify(error instanceof Error && error.message === 'client.presentations.tooLarge'
        ? 'tooLarge' : 'invalid');
    } finally { if (token === visit.current) setPending(false); }
  }
  async function exportFile(id: string) {
    if (id === library.current?.info.id && options.exportCurrent) return options.exportCurrent();
    const current = checkpoint();
    const token = visit.current;
    setPending(true);
    try {
      const data = await library.read(id);
      if (data?.bytes && current()) await options.saveCopy(data.info.name, data.bytes);
    } catch { if (current()) library.notify('exportFailed'); }
    finally { if (token === visit.current) setPending(false); }
  }
  return { guard, importFile, exportFile, busy: library.busy || pending || !!options.saving };
}

export function usePresentations(library: PresentationLibrary, options: Options) {
  const active = useViewActive();
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  useSyncExternalStore(library.subscribe, library.snapshot);
  const { current, rows, issue, loaded } = library;
  const selected = current?.info.id;
  const { guard, importFile, exportFile, busy } = useFiles(library, options, active);
  const fileDialog = useFileDialog(library, active);
  const locale = localeForLanguage(language);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [locale]);
  const tree = useLibraryTree(library, rows.map(row => ({
    id: row.id, title: row.name, selected: row.id === selected, local: true, date: date.format(row.updated),
    status: t(row.id === selected && options.dirty ? 'client.presentations.unsaved' : 'client.presentations.saved'),
  })), {
    active, locale, create: parentId => guard(() => void library.create(parentId)),
    open: id => { if (id !== selected) guard(() => void library.open(id)); },
  });
  const dialog = fileDialog.dialog ?? tree.dialog;
  const back = () => {
    if (dialog) dialog.cancel();
    else if (current) guard(() => library.close());
    else options.onBack();
  };
  const createLabel = t('client.presentations.new');
  const upload = { label: t('client.presentations.import'), run(parentId?: string) {
    tree.clear();
    void importFile(parentId);
  } };
  const records = new Map(rows.map(row => [row.id, row]));
  const list: LibraryList = {
    kind: 'presentations', active, busy, loaded, loadingFailed: !!issue, tree, dialog, selected,
    title: t('client.presentations.title'), createLabel, importFile: upload,
    hint: t('client.presentations.localOnly'), searchLabel: t('client.presentations.search'),
    noResults: t('client.presentations.noResults'), empty: t('client.presentations.empty'),
    select: t('client.presentations.select'),
    back: () => guard(() => { library.close(); options.onBack(); }),
    actions({ kind, id }) {
      if (kind === 'folder') {
        const menu = folderActions(tree, id, { create: createLabel, importFile: upload });
        const index = library.folders.index;
        if (!selected || !index.ancestors(index.parents.get(selected) ?? '').has(id)) return menu;
        return menu.map(action => action.key === 'delete' ? { ...action, run: () => guard(action.run) } : action);
      }
      const row = records.get(id)!;
      const actions: LibraryAction[] = [
        { key: 'rename', label: t('client.projectExplorer.rename'), run: () => fileDialog.ask(id, false) },
      ];
      if ((id === selected && options.exportCurrent) || (row.size && /\.pptx$/i.test(row.name))) {
        actions.push({ key: 'export', label: t('client.presentations.export'), run: () => void exportFile(id) });
      }
      const remove = () => fileDialog.ask(id, true);
      actions.push({ key: 'delete', label: t('client.projectExplorer.delete'),
        run: () => id === selected ? guard(remove) : remove() });
      return actions;
    },
  };
  const reference = useDiscoveryReference('presentations', (id: string, signal) =>
    library.copyForAgent(id, signal, options.flush));
  useAgentDocument(list, library.editorName || current?.info.name, reference.attach);
  const assistant = usePresentationAssistant();
  const message = issue && isFolderNotice(issue) ? folderMessage(issue)
    : issue ? t('client.presentations.' + issue, { size: presentationMiB }) : '';
  const retry = issue === 'loadFailed' ? () => void library.refresh() : undefined;
  // Without an initial list, dismissing the error would leave only a spinner and no way to retry.
  const dismiss = loaded ? () => library.notify() : undefined;
  return { active, current, list, back, message, retry, dismiss, assistant };
}
