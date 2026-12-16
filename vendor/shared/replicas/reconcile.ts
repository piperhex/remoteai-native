import { cleanTitle, currentCopy, type ReplicaChange, type ReplicaCopy, type ReplicaEntry,
  type ReplicaFormat, type ReplicaRecord } from './model';
import { directoryChange } from './transfer';

export function publishedFields<Body>(copy: ReplicaCopy<Body>, format: ReplicaFormat<Body>) {
  return directoryChange({ ...copy, title: format.title(copy.title) }, format);
}

export function matchesEntry(change: ReplicaChange, entry: ReplicaEntry) {
  return entry.title === change.title && entry.versionKey === change.versionKey && entry.deleted === change.deleted;
}

interface Reconciliation<Body> {
  rows: ReplicaRecord<Body>[];
  notice?: 'conflict' | 'changed';
}

// Compare only per-document revisions. No device clock participates in conflict resolution.
export function reconcile<Body>(row: ReplicaRecord<Body>, remote: ReplicaEntry,
  newId: () => string, format: ReplicaFormat<Body>): Reconciliation<Body> {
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

  return fork(local, base, newId, format);
}

function fork<Body>(local: ReplicaCopy<Body>, base: ReplicaRecord<Body>,
  newId: () => string, format: ReplicaFormat<Body>): Reconciliation<Body> {
  // Write the fork first even when the underlying storage only supports single-key transactions.
  const title = cleanTitle(format.conflictTitle(format.title(local.title)));
  const conflict = { id: newId(), draft: { ...local, title, revision: 0, modified: Date.now() } };
  return { rows: [conflict, base], notice: 'conflict' };
}

// A metadata refresh in another tab must never evict the only copy of a document.
export function reconcileTab<Body>(row: ReplicaRecord<Body>, disk: ReplicaRecord<Body>,
  newId: () => string, format: ReplicaFormat<Body>): Reconciliation<Body> {
  const pending = row.draft ?? row.outgoing?.copy;
  if (pending) {
    const saved = currentCopy(disk);
    if (saved && pending.salt === saved.salt && pending.title === saved.title && pending.deleted === saved.deleted) {
      return { rows: [disk] };
    }
    if (pending.deleted) return { rows: [disk], notice: 'changed' };
    return fork(pending, disk, newId, format);
  }
  if (row.remote && row.remote.revision > (disk.remote?.revision ?? 0)) {
    const result = reconcile(disk, row.remote, newId, format);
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
