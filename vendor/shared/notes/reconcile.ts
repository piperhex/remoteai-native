import { displayText } from '../localization/messages';
import { cleanTitle, currentCopy, type NoteCopy, type NoteEntry, type NoteRecord } from './model';
import { directoryChange } from './transfer';

export function noteTitle(title: string) {
  return title.trim() || displayText('client.notes.untitled');
}

export function publishedFields(copy: NoteCopy) {
  return directoryChange({ ...copy, title: noteTitle(copy.title) });
}

export function matchesEntry(change: ReturnType<typeof publishedFields>, entry: NoteEntry) {
  return entry.title === change.title && entry.versionKey === change.versionKey && entry.deleted === change.deleted;
}

interface Reconciliation {
  rows: NoteRecord[];
  notice?: 'conflict' | 'changed';
}

// Compare only per-note revisions. No device clock participates in conflict resolution.
export function reconcile(row: NoteRecord, remote: NoteEntry, newId: () => string): Reconciliation {
  if (row.remote && row.remote.revision >= remote.revision) return { rows: [] };
  const { id, draft, outgoing } = row;
  const base = { id, remote, copy: remote.deleted ? undefined : row.copy };
  if (outgoing && matchesEntry(outgoing.change, remote)) {
    return { rows: [{
      id, remote,
      copy: remote.deleted ? undefined : { ...outgoing.copy, revision: remote.revision, modified: remote.modified },
      draft: draft && { ...draft, revision: remote.revision },
    }] };
  }
  const local = draft ?? outgoing?.copy;
  if (!local) {
    if (base.copy && row.remote?.versionKey === remote.versionKey && base.copy.revision === row.remote.revision) {
      base.copy = { ...base.copy, title: remote.title, revision: remote.revision, modified: remote.modified };
    }
    return { rows: [base] };
  }
  if (local.revision >= remote.revision) return { rows: [{ ...row, remote }] };
  if (local.deleted) return { rows: [base], notice: remote.deleted ? undefined : 'changed' };

  return forkNote(local, base, newId);
}

function forkNote(local: NoteCopy, base: NoteRecord, newId: () => string): Reconciliation {
  // Write the fork first even when the underlying storage only supports single-key transactions.
  const title = cleanTitle(displayText('client.notes.conflictTitle', { title: noteTitle(local.title) }));
  const fork = { id: newId(), draft: { ...local, title, revision: 0, modified: Date.now() } };
  return { rows: [fork, base], notice: 'conflict' };
}

// A metadata refresh in another tab must never evict the only copy of a note.
export function reconcileTab(row: NoteRecord, disk: NoteRecord, newId: () => string): Reconciliation {
  const pending = row.draft ?? row.outgoing?.copy;
  if (pending) {
    const saved = currentCopy(disk);
    if (saved && pending.salt === saved.salt && pending.title === saved.title && pending.deleted === saved.deleted) {
      return { rows: [disk] };
    }
    if (pending.deleted) return { rows: [disk], notice: 'changed' };
    return forkNote(pending, disk, newId);
  }
  if (row.remote && row.remote.revision > (disk.remote?.revision ?? 0)) {
    const result = reconcile(disk, row.remote, newId);
    if (result.rows.length && row.copy?.revision === row.remote.revision) {
      result.rows[result.rows.length - 1].copy = row.copy;
    }
    return result;
  }
  if (row.copy && !disk.remote?.deleted && row.copy.revision > (disk.copy?.revision ?? 0)) {
    return { rows: [{ ...disk, copy: row.copy }] };
  }
  return { rows: [disk] };
}
