import { useEffect, useMemo, useState } from 'react';
import type { ProjectDirectoriesResponse, ProjectPickerProps } from '../remote-chat/projectDirectories';
import { loadDirectory } from './loadDirectory';
import { entryDate, entrySize, entryType, samePath, textKey, visibleEntries, type ExplorerEntry, type Sort,
  type Translate } from './model';

export interface MobileFilesProps<Device> {
  device?: Device; devices: Device[]; chooseDevice: (id: string) => void; onBack: () => void;
  load: ProjectPickerProps['load']; ready: boolean;
}
export const fileOptionGroups = [
  ['tiles', 'list'], ['name', 'size', 'modified', 'type'], ['ascending', 'descending'],
] as const;
type FileOption = typeof fileOptionGroups[number][number];

export const mobileFileShortcuts = [
  { key: 'home', label: 'client.ssh.home' },
  { key: 'desktop', label: 'client.projectExplorer.desktop' },
  { key: 'documents', label: 'client.projectPicker.documents' },
  { key: 'pictures', label: 'client.projectExplorer.pictures' },
  { key: 'videos', label: 'client.projectExplorer.videos' },
] as const;

/** The volume stays visible while the path following it can ellipsize from the left. */
export function splitVolume(path: string) {
  const volume = path.match(/^(?:[a-z]:|[\\/]{2}[^\\/]+[\\/][^\\/]+|\/)/i)?.[0] ?? '';
  return [volume, path.slice(volume.length)] as const;
}

export function fileCaption(entry: ExplorerEntry, locale: string, t: Translate) {
  return [
    entry.modified == null ? '' : entryDate(entry, locale),
    entry.directory ? '' : entrySize(entry, locale),
  ].filter(Boolean).join('  ·  ') || entryType(entry, t);
}

export function fileDetails(entry: ExplorerEntry, locale: string, t: Translate) {
  return [
    [t(textKey('name')), entry.name], [t(textKey('location')), entry.path], [t(textKey('type')), entryType(entry, t)],
    [t(textKey('size')), entrySize(entry, locale)], [t(textKey('modified')), entryDate(entry, locale)],
  ];
}

export function useMobileFiles({ load, ready, onBack }: Pick<MobileFilesProps<unknown>, 'load' | 'ready' | 'onBack'>) {
  const [paths, setPaths] = useState(['']);
  const directory = paths[paths.length - 1];
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<ProjectDirectoriesResponse>();
  const [shortcuts, setShortcuts] = useState<ProjectDirectoriesResponse['shortcuts']>();
  const [failed, setFailed] = useState(false);
  const [panel, setPanel] = useState<'options' | 'devices' | null>(null);
  const [searching, setSearching] = useState(false);
  const [file, setFile] = useState<ExplorerEntry>();
  const [query, setQuery] = useState('');
  const [layout, setLayout] = useState<'tiles' | 'list'>('list');
  const [sort, setSort] = useState<Sort>('name');
  const [order, setOrder] = useState<'ascending' | 'descending'>('ascending');
  useEffect(() => {
    let current = true;
    setListing(undefined); setFailed(false);
    if (ready) void loadDirectory(load, directory, true).then(result => {
      if (!current) return;
      setListing(result);
      if (!directory) setShortcuts(result.shortcuts);
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [load, ready, directory, revision]);
  const entries = useMemo(() => visibleEntries({
    entries: (listing?.entries ?? []).map(entry => ({ ...entry, directory: entry.directory !== false })),
    hidden: true, query, sort, descending: order === 'descending',
  }), [listing, query, sort, order]);
  const closePanel = () => setPanel(null);
  const toggleSearch = () => { setSearching(!searching); setQuery(''); };
  const openDirectory = (path: string) => {
    setFile(undefined); setSearching(false); setQuery('');
    if (samePath(path, directory)) return;
    setListing(undefined); setPaths(current => [...current, path]);
  };
  const open = (entry: ExplorerEntry) => entry.directory ? openDirectory(entry.path) : setFile(entry);
  const openShortcut = (key: typeof mobileFileShortcuts[number]['key']) => {
    const path = shortcuts?.[key];
    if (ready && path) openDirectory(path);
  };
  const back = () => {
    if (panel) closePanel();
    else if (file) setFile(undefined);
    else if (searching) toggleSearch();
    else if (paths.length > 1) { setListing(undefined); setPaths(current => current.slice(0, -1)); }
    else onBack();
  };
  const chooseOption = (option: FileOption) => {
    if (option === 'tiles' || option === 'list') setLayout(option);
    else if (option === 'ascending' || option === 'descending') setOrder(option);
    else setSort(option);
    setPanel(null);
  };
  const status = !ready ? 'client.downloads.connectToThisComputerToBrowseItsFiles'
    : failed ? textKey('loadError') : !listing ? 'client.mobile.loadingFolder'
    : !entries.length ? textKey(query.trim() ? 'noMatches' : 'empty') : undefined;
  return { directory: listing?.directory || directory, entries, panel, setPanel, closePanel, file, setFile, query, setQuery,
    searching, toggleSearch, layout, sort, order, back, open, shortcuts, openShortcut, chooseOption, status,
    truncated: listing?.truncated,
    refresh: () => setRevision(value => value + 1) };
}
