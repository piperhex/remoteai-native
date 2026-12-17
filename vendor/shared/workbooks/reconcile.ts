import { cleanTitle, type ReplicaChange, type ReplicaEntry } from '../replicas/model';
import { matchesEntry } from '../replicas/reconcile';
import { copyName, type WorkbookInfo, type WorkbookSyncState } from './model';
import type { Mutation } from './store';

export interface Reconciliation extends Mutation {
  notice?: 'conflict' | 'changed';
}

export const pending = (info: WorkbookInfo) => !info.sync || !!info.sync.pending;

// Only these four fields ever leave the device over HTTP. A rename of an uncached or
// outdated workbook must always reference the current directory key.
export function projection(info: WorkbookInfo): ReplicaChange | undefined {
  const { remote, pending, local } = info.sync ?? {};
  const revision = remote?.revision ?? 0;
  if (pending === 'delete') return { revision, title: '', versionKey: '', deleted: true };
  const versionKey = pending === 'rename' ? remote?.versionKey : local?.key;
  if (!versionKey) return;
  return { revision, title: cleanTitle(info.name).trim(), versionKey, deleted: false };
}

function acknowledged(info: WorkbookInfo, remote: ReplicaEntry): Reconciliation {
  const { local, pending } = info.sync!;
  const desired = projection(info);
  if (desired && matchesEntry(desired, remote)) {
    if (remote.deleted) return {};
    // Do not shuffle the local list or replace original timestamps on first publication.
    const updated = info.sync!.remote ? remote.modified : info.updated;
    return { info: { ...info, updated, sync: { remote, local } } };
  }
  // An edit, rename or deletion reached disk after the request was sent. Advance its
  // base revision without acknowledging the newer local change.
  return { info: { ...info, sync: { remote, local, pending } } };
}

function incoming(remote: ReplicaEntry, before?: WorkbookInfo, local?: WorkbookSyncState['local']) {
  if (remote.deleted) return;
  return { id: remote.id, name: remote.title, version: (before?.version ?? 0) + 1,
    updated: remote.modified, sheet: local ? before!.sheet : 0, sync: { remote, local } };
}

// A device that only has the name can rename the sole copy being edited elsewhere.
// Keep the two independent edits on the same ID so the renamed entry always has a source.
function mergeRename(before: WorkbookInfo, remote: ReplicaEntry): Reconciliation | undefined {
  if (remote.deleted || !before.sync) return;
  const { remote: base, outgoing, local, pending } = before.sync;
  const version = before.version + 1;
  if (pending === 'rename' && base?.title === remote.title) {
    return { info: { ...before, version, sync: { remote, local, pending } } };
  }
  if (pending !== 'save') return;
  const previous = outgoing?.versionKey === remote.versionKey ? outgoing : base;
  if (previous?.versionKey !== remote.versionKey) return;
  // If both devices renamed it, the first accepted title wins. Forking here could
  // leave the original directory entry without a device that can still serve it.
  const renamed = before.name !== previous.title && before.name !== remote.title;
  const sync = local?.key === remote.versionKey ? { remote, local } : { remote, local, pending };
  return { info: { ...before, version, name: remote.title, sync }, notice: renamed ? 'changed' : undefined };
}

/** Version order is per file. Never resolve divergent offline edits by wall-clock time. */
export function reconcileWorkbook(before: WorkbookInfo | undefined, remote: ReplicaEntry,
  randomId: () => string): Reconciliation | undefined {
  if (!before) return remote.deleted ? undefined : { info: incoming(remote) };
  const state = before.sync;
  if (state?.remote && state.remote.revision >= remote.revision) return;
  if (state?.outgoing && matchesEntry(state.outgoing, remote)) return acknowledged(before, remote);

  if (!pending(before)) return { info: incoming(remote, before, state?.local) };
  const merged = mergeRename(before, remote);
  if (merged) return merged;
  if (state?.pending === 'delete' || state?.pending === 'rename') {
    // A stale delete/rename cannot overwrite a newer document or bring back a tombstone.
    const notice = remote.deleted && state.pending === 'delete' ? undefined : 'changed';
    return { info: incoming(remote, before, state.local), notice };
  }
  const fork: WorkbookInfo = { ...before, id: randomId(), name: copyName(before.name),
    version: 1, updated: Date.now(), sync: { local: { salt: randomId() }, pending: 'save' } };
  return { info: incoming(remote, before), fork, notice: 'conflict' };
}
