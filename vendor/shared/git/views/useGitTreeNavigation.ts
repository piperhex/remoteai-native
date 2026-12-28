import { useState, type KeyboardEvent } from 'react';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { openingScope } from '../staging/model';

const treeKeys = new Set(['Enter', ' ', 'Home', 'End', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']);

function openChange(panel: RemoteGit, row: GitFileRow) {
  const { file, path } = row;
  if (!file || panel.busy) return;
  if (file.conflict) return void panel.openConflict(path);
  if (panel.stagingAvailable && !file.submodule && !panel.changes?.integration) {
    panel.setStagingReview({ path, scope: openingScope(panel, file) });
    return;
  }
  panel.setDetail({ kind: 'diff', path, title: path });
}

function neighbor(rows: GitFileRow[], index: number, key: string) {
  const row = rows[index];
  if (key === 'ArrowDown') return rows[index + 1];
  if (key === 'ArrowUp') return rows[index - 1];
  if (key === 'Home') return rows[0];
  if (key === 'End') return rows.at(-1);
  if (key === 'ArrowRight' && row.kind !== 'file') return rows[index + 1];
  if (key !== 'ArrowLeft') return;
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].depth < row.depth) return rows[i];
  }
}

/** The cursor is for navigation and diff review. Only a checkbox or Space changes the commit set. */
export function useGitTreeNavigation(panel: RemoteGit, connected: boolean) {
  const { rows, toggleFolder } = panel.fileList;
  const [cursor, setCursor] = useState<string>();
  const [request, setRequest] = useState<{ id: string }>();
  const focused = rows.find(row => row.id === cursor) ?? rows[0];
  const open = (row?: GitFileRow) => {
    if (!row) return;
    if (row.kind !== 'file') toggleFolder(row.id);
    else if (connected) openChange(panel, row);
  };
  const keyDown = (event: KeyboardEvent, row: GitFileRow) => {
    const key = event.key;
    const diff = (event.ctrlKey || event.metaKey) && key.toLowerCase() === 'd';
    if (event.altKey || event.nativeEvent.isComposing || panel.busy) return;
    if (!diff && (event.ctrlKey || event.metaKey)) return;
    if (!diff && !treeKeys.has(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (diff || key === 'Enter') return open(row);
    if (key === ' ') return panel.selectFiles(row.files);
    const expand = (key === 'ArrowLeft' && !row.collapsed) || (key === 'ArrowRight' && row.collapsed);
    if (row.kind !== 'file' && expand) return toggleFolder(row.id);
    const target = neighbor(rows, rows.indexOf(row), key);
    if (target) { setCursor(target.id); setRequest({ id: target.id }); }
  };
  return { focused, cursor, setCursor, open, keyDown, request };
}
