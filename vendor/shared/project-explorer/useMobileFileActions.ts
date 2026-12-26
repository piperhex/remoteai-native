import type { MessageKey } from '@remoteai/i18n';
import { useState } from 'react';
import { isPresentation } from '../file-preview/office/format';
import { useReferenceDownloadedFile } from '../chat/DownloadedFileContext';
import { projectFileReference } from '../chat/useProjectFileCandidates';
import { canPreviewCompletedDownload } from '../downloads/previewCompletedDownload';
import type { BrowserHost, EntryRequest } from '../project-browser/entryActions';
import type { ProjectBrowserClient } from '../project-browser/protocol';
import { useTreeActions, type TreeCommand } from '../project-browser/useTreeActions';
import { pathParts, samePath, type ExplorerEntry } from './model';
import type { MobileFilesProps, useMobileFiles } from './useMobileFiles';

export interface DiscoveryFilesProps<Device> extends MobileFilesProps<Device> {
  client: ProjectBrowserClient;
  onReferenced: () => void;
}
type Command = TreeCommand | 'preview';
const labels = {
  preview: 'client.filePreview.openInBuiltInBrowser', reference: 'client.projectBrowser.referenceFile',
  createFile: 'client.projectBrowser.newFile', createFolder: 'client.projectBrowser.newFolder',
  cut: 'client.projectBrowser.cut', copy: 'client.projectBrowser.copied', copyPath: 'client.composer.copyPath',
  paste: 'client.projectBrowser.paste', rename: 'client.projectBrowser.renamed', delete: 'client.projectBrowser.deleted',
  download: 'client.projectBrowser.download',
} as const satisfies Partial<Record<Command, MessageKey>>;
type MobileCommand = keyof typeof labels;
const volume = (path: string) => pathParts(path)[0].path;
function previewLabel(item: ExplorerEntry) {
  return isPresentation(item.name) ? 'client.chat.preview' : labels.preview;
}

function menuItems(item: ExplorerEntry, options: {
  directory: string; clipboard?: ExplorerEntry; preview: boolean; download: boolean;
}) {
  const root = samePath(item.path, volume(item.path));
  const current = samePath(item.path, options.directory);
  const source = options.clipboard;
  const canPaste = source && samePath(volume(source.path), volume(item.path))
    && !pathParts(item.path).some(parent => samePath(source.path, parent.path));
  const commands: { key: MobileCommand; label: MessageKey; disabled: boolean }[] = [];
  const add = (key: MobileCommand, disabled = false) => commands.push({ key, disabled,
    label: key === 'preview' ? previewLabel(item) :
      key === 'download' && item.directory ? 'client.projectBrowser.downloadAsZip' : labels[key] });
  if (options.preview) add('preview');
  add('reference');
  if (item.directory) { add('createFile'); add('createFolder'); }
  add('cut', root || current); add('copy', root); add('copyPath');
  if (item.directory) add('paste', !canPaste);
  add('rename', root || current); add('delete', root || current);
  if (options.download && !root) add('download');
  return commands;
}

export function useMobileFileActions(browser: ReturnType<typeof useMobileFiles>, props: {
  client: ProjectBrowserClient; ready: boolean; host: BrowserHost; onReferenced: () => void;
  preview?: (entry: ExplorerEntry) => void;
}) {
  const reference = useReferenceDownloadedFile();
  const [selected, setSelected] = useState<{ client: ProjectBrowserClient; path: string; cwd: string }>();
  const presentation = selected?.client === props.client ? selected : undefined;
  const closePresentation = () => { setSelected(undefined); browser.refresh(); };
  const mutate = async (request: EntryRequest) => {
    const result = await props.client.mutate({ ...request, cwd: volume(request.path) });
    if (browser.file && samePath(browser.file.path, request.path)) browser.setFile(undefined);
    browser.refresh();
    return result;
  };
  const download = props.host.download;
  const host: BrowserHost = { ...props.host, reference: async entry => {
    await reference(async () => projectFileReference(entry));
    props.onReferenced();
  }, download: download && (({ path }) => download({ cwd: volume(path), path })) };
  const tree = useTreeActions({ host, connected: props.ready, cwd: volume(browser.directory), documents: { mutate },
    choose: () => {} });
  const entry: ExplorerEntry | undefined = tree.menu?.entry;
  const canPreview = (item: ExplorerEntry) => props.ready && !item.directory && (isPresentation(item.name)
    || (!!props.preview && !!props.client.transfer
      && canPreviewCompletedDownload({ name: item.name, size: item.size ?? 0 }, props.client.previewMode)));
  const items = entry ? menuItems(entry, { directory: browser.directory, clipboard: tree.clipboard?.entry,
    preview: canPreview(entry), download: !!download }) : [];
  const preview = (item: ExplorerEntry) => {
    if (!canPreview(item)) return;
    // Keep the file service's revision and save capability instead of opening a detached download.
    if (!isPresentation(item.name)) { props.preview?.(item); return; }
    const cwd = pathParts(item.path).at(-2)?.path;
    if (cwd) setSelected({ client: props.client, path: item.path, cwd });
  };
  const select = (key: MobileCommand) => {
    if (!entry || !props.ready || !items.some(item => item.key === key && !item.disabled)) return;
    if (key === 'preview') { tree.close(); preview(entry); }
    else tree.command(entry, key);
  };
  return { ...tree, entry, items, select, preview, canPreview, previewLabel, presentation, closePresentation,
    presentationHost: props.host,
    showEntry: (entry: ExplorerEntry) => tree.show({ entry, x: 0, y: 0 }) };
}
export type MobileFileActions = ReturnType<typeof useMobileFileActions>;
