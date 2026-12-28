import { Checkbox } from 'antd';
import { useMemo, useState } from 'react';
import { t } from '../../localization/browserClient';
import { compactDirectory, fileTree, type GitFileNode } from '../../remote-chat/gitFiles';
import type { GitCommitFile } from '../../remote-chat/gitTypes';
import { commitFileStatus } from '../../remote-chat/gitCommitFiles';
import { GitFileIcon } from './GitFileIcon';
import { GitIcon } from './GitIcon';

type Node = GitFileNode<GitCommitFile>;
export interface RevisionRow {
  id: string;
  kind: 'revision';
  node: Node;
  depth: number;
  collapsed: boolean;
}

function visibleRows(nodes: Node[], closed: Set<string>, depth = 0): RevisionRow[] {
  return nodes.flatMap(item => {
    const node = item.path ? compactDirectory(item) : item;
    const collapsed = closed.has(node.path);
    const row: RevisionRow = { id: 'revision:' + node.path, node, kind: 'revision', depth, collapsed };
    return collapsed || !node.children.length ? [row] : [row, ...visibleRows(node.children, closed, depth + 1)];
  });
}

/** A historical path can also occur in the working tree. Keep expansion and selection independent. */
export function useRevisionTree(files?: GitCommitFile[], heading?: string) {
  const [closed, setClosed] = useState(new Set<string>());
  const nodes = useMemo(() => {
    if (!files?.length) return [];
    const children = fileTree(files);
    return heading ? [{ name: heading, path: '', children, files }] : children;
  }, [files, heading]);
  const rows = useMemo(() => visibleRows(nodes, closed), [nodes, closed]);
  const toggle = (path: string) => setClosed(previous => {
    const next = new Set(previous);
    if (!next.delete(path)) next.add(path);
    return next;
  });
  const collapse = () => setClosed(new Set(visibleRows(nodes, new Set())
    .filter(row => !row.node.file).map(row => row.node.path)));
  return { rows, toggle, collapse, expand: () => setClosed(new Set()) };
}

interface Props {
  row: RevisionRow;
  toggle: (path: string) => void;
  view: (path: string) => void;
  disabled?: boolean;
  active?: string;
  history?: boolean;
  selection?: { selected: Set<string>; change: (next: string[]) => void };
}

function FileCheck({ node, disabled, selection }: { node: Node } & Pick<Props, 'disabled' | 'selection'>) {
  if (!selection) return null;
  const { selected, change } = selection;
  const paths = node.files.map(file => file.path);
  const checked = paths.every(path => selected.has(path));
  const some = paths.some(path => selected.has(path));
  return <Checkbox aria-label={node.path} disabled={disabled} checked={checked} indeterminate={!checked && some}
    onChange={() => {
      const next = new Set(selected);
      for (const path of paths) {
        if (checked) next.delete(path);
        else next.add(path);
      }
      change([...next]);
    }} />;
}

export function RevisionFile({ row, toggle, view, disabled, active, selection, history }: Props) {
  const { node, depth, collapsed } = row;
  const { path, name, file, files } = node;
  const label = path || name;
  const description = file ? t(commitFileStatus(file.status).label) : t('client.gitStaging.fileCount', {
    count: files.length,
  });
  const open = () => file ? view(path) : toggle(path);
  return <div className="git-file git-revision-file" data-area="revision" data-active={!!file && path === active}
    role="treeitem" aria-level={depth + 1} aria-expanded={file ? undefined : !collapsed}
    style={{ paddingInlineStart: `calc(.2em + min(${depth * 1.5}em, 28%))` }}>
    <span className="git-tree-chevron" aria-hidden onClick={() => { if (!file) toggle(path); }}>
      {!file && <GitIcon name={collapsed ? 'right' : 'down'} />}
    </span>
    <FileCheck node={node} selection={selection} disabled={disabled} />
    <button className={history && file ? 'git-file-button git-commit-file' : 'git-file-button'}
      type="button" disabled={!!file && disabled} onClick={open}
      aria-label={t(file ? 'client.git.view' : 'client.git.expandOrCollapse', { path: label })}
      aria-expanded={file ? undefined : !collapsed} title={label + ' · ' + description}>
      {path ? <GitFileIcon path={path} folder={!file} /> : <GitIcon name="warning" className="git-amend-icon" />}
      <span className="git-file-name" data-tone={file && revisionTone(file.status)}>{name}</span>
      {!file && <small>{description}</small>}
      {file?.originalPath && <small>{file.originalPath} → {path}</small>}
      {file && history && <small className="git-commit-status">{description}</small>}
    </button>
  </div>;
}

function revisionTone(status: string) {
  if (status === 'A') return 'added';
  if (status === 'D') return 'deleted';
  if (status === 'R' || status === 'C') return 'renamed';
  return 'modified';
}
