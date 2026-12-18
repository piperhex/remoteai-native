import { titleLimit } from '../replicas/model';
import { type LibraryFolder, type LibraryTree, type Placement, rootFolder } from './tree';

interface Merge { base: LibraryTree; local: LibraryTree; remote: LibraryTree }

const byId = <T extends Placement>(items: T[]) => new Map(items.map(item => [item.id, item]));

/** Apply only the fields changed on this device. A concurrent deletion always wins over a stale move. */
export function mergeTree({ base, local, remote }: Merge) {
  let conflict = false;
  const field = (before: string, mine: string, theirs: string) => {
    if (before === mine || mine === theirs) return theirs;
    if (before === theirs) return mine;
    conflict = true;
    return theirs;
  };
  const original = byId(base.folders);
  const updated = byId(local.folders);
  const folders = byId(remote.folders);
  for (const folder of local.folders) {
    const old = original.get(folder.id);
    const current = folders.get(folder.id);
    if (!old && !current) folders.set(folder.id, folder);
    if (!old || !current) continue;
    const title = field(old.title, folder.title, current.title);
    const parentId = field(old.parentId, folder.parentId, current.parentId);
    folders.set(folder.id, { id: folder.id, title, parentId });
  }
  for (const { id } of base.folders) if (!updated.has(id)) folders.delete(id);
  const repaired = repairFolders(folders);
  const placements = mergePlacements({ base, local, remote }, field, folders);
  const tree = { revision: remote.revision, folders: [...folders.values()], placements };
  return { tree, conflict: conflict || repaired };
}

function mergePlacements({ base, local, remote }: Merge, field: (a: string, b: string, c: string) => string,
  folders: Map<string, LibraryFolder>) {
  const original = byId(base.placements);
  const updated = byId(local.placements);
  const current = byId(remote.placements);
  const result: Placement[] = [];
  for (const id of new Set([...current.keys(), ...updated.keys()])) {
    const parentId = field(original.get(id)?.parentId ?? '', updated.get(id)?.parentId ?? '',
      current.get(id)?.parentId ?? '');
    if (folders.has(parentId)) result.push({ id, parentId });
  }
  return result;
}

function uniqueName(name: string, taken: Set<string>) {
  let candidate = name;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) {
    const suffix = ' (' + i + ')';
    candidate = Array.from(name).slice(0, titleLimit - suffix.length).join('') + suffix;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

// Two legal moves can jointly form a cycle. Keep every surviving folder accessible from the root.
function repairFolders(folders: Map<string, LibraryFolder>) {
  const visited = new Set<string>();
  const names = new Map<string, Set<string>>();
  let changed = false;
  for (const { id } of folders.values()) {
    const path = new Set<string>();
    let item = folders.get(id);
    while (item && !visited.has(item.id)) {
      path.add(item.id);
      visited.add(item.id);
      if (item.parentId && (!folders.has(item.parentId) || path.has(item.parentId))) {
        folders.set(item.id, { ...item, parentId: rootFolder });
        changed = true;
        break;
      }
      item = folders.get(item.parentId);
    }
  }
  for (const item of folders.values()) {
    const taken = names.get(item.parentId) ?? new Set<string>();
    names.set(item.parentId, taken);
    const title = uniqueName(item.title, taken);
    if (title === item.title) continue;
    folders.set(item.id, { ...item, title });
    changed = true;
  }
  return changed;
}
