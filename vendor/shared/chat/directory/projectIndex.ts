import { PROJECT_PREVIEW, sectionId, type ProjectRow, type ProjectEntry, type ProjectPage } from './projects';

export interface IndexedMember extends ProjectRow {
  key: string;
  running?: boolean;
  pinned?: boolean;
  unread?: boolean;
}
interface Section {
  rows: Map<string, IndexedMember>;
  ordered?: IndexedMember[];
  entry?: ProjectEntry;
  keep: boolean;
}

function compare(a: IndexedMember, b: IndexedMember) {
  return Number(Boolean(b.running)) - Number(Boolean(a.running))
    || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    || b.updatedAt - a.updatedAt || b.id.localeCompare(a.id);
}

/** Per-stream membership stays on the host. A loaded ID is the anchor, never a mutable offset. */
export class ProjectIndex {
  private readonly members = new Map<string, IndexedMember>();
  private readonly sections = new Map<string, Section>();
  private readonly sent = new Set<string>();
  private ordering?: ProjectEntry[];
  private readonly keys = new Map<string, string>();
  private readonly labels = new Map<string, string>();
  private readonly pins = new Set<string>();
  constructor(labels: Map<string, string>, pins = new Set<string>()) {
    for (const [path, label] of labels) {
      const key = this.headingKey(path);
      this.section(key).keep = true;
      if (label) this.labels.set(key, label);
    }
    for (const key of pins) this.pins.add(this.headingKey(key));
  }

  /** Send the first original spelling to every client, including clients that group by exact key. */
  private headingKey(key: string) {
    if (!key.startsWith('project:')) return key;
    const id = sectionId(key);
    const known = this.keys.get(id);
    if (known) return known;
    this.keys.set(id, key);
    return key;
  }

  private section(key: string) {
    let section = this.sections.get(key);
    if (!section) {
      section = { rows: new Map(), keep: false };
      this.sections.set(key, section);
    }
    return section;
  }

  get(id: string) { return this.members.get(id); }

  upsert(row: IndexedMember) {
    const key = this.headingKey(row.key);
    if (row.key !== key) row = { ...row, key };
    const previous = this.members.get(row.id);
    if (previous && previous.key === row.key && previous.cwd === row.cwd && previous.updatedAt === row.updatedAt
      && !!previous.running === !!row.running && !!previous.pinned === !!row.pinned
      && !!previous.unread === !!row.unread) return;
    if (previous && previous.key !== row.key) this.remove(row.id);
    this.members.set(row.id, row);
    const section = this.section(row.key);
    section.rows.set(row.id, row);
    if (section.entry && previous?.key === row.key && row.updatedAt >= previous.updatedAt) {
      const unread = (section.entry.unread ?? 0) + Number(!!row.unread) - Number(!!previous.unread);
      const running = (section.entry.running ?? 0) + Number(!!row.running) - Number(!!previous.running);
      section.entry = { ...section.entry, updatedAt: Math.max(row.updatedAt, section.entry.updatedAt),
        unread: unread || undefined, running: running || undefined };
    } else section.entry = undefined;
    if (!previous || previous.key !== row.key || compare(previous, row)) section.ordered = undefined;
    this.ordering = undefined;
  }

  remove(id: string) {
    const row = this.members.get(id);
    if (!row) return;
    this.members.delete(id);
    this.sent.delete(id);
    const section = this.sections.get(row.key)!;
    section.rows.delete(id);
    if (!section.keep && !section.rows.size) this.sections.delete(row.key);
    section.ordered = undefined;
    section.entry = undefined;
    this.ordering = undefined;
  }

  mark(id: string) {
    const row = this.members.get(id);
    if (!row || this.sent.has(id)) return;
    this.sent.add(id);
    const section = this.sections.get(row.key)!;
    if (section.entry) section.entry = { ...section.entry, loaded: section.entry.loaded + 1 };
    this.ordering = undefined;
  }

  entry(key: string): ProjectEntry | undefined {
    const section = this.sections.get(key);
    if (!section || section.entry) return section?.entry;
    let loaded = 0, updatedAt = 0, unread = 0, running = 0;
    for (const row of section.rows.values()) {
      if (this.sent.has(row.id)) loaded++;
      if (row.unread) unread++;
      if (row.running) running++;
      updatedAt = Math.max(updatedAt, row.updatedAt);
    }
    return section.entry = { kind: 'project', key, label: this.labels.get(key) ?? '',
      count: section.rows.size, loaded, updatedAt, ...(unread && { unread }), ...(running && { running }) };
  }

  headings() {
    return this.ordering ??= [...this.sections.keys()].map(key => this.entry(key)!).sort((a, b) =>
      Number(this.pins.has(b.key)) - Number(this.pins.has(a.key))
      || b.updatedAt - a.updatedAt || a.key.localeCompare(b.key));
  }

  select(page: ProjectPage, max: number) {
    const ids: string[] = [];
    for (const key of page.keys) {
      const section = this.sections.get(key);
      if (!section) continue;
      const loaded = this.entry(key)!.loaded;
      const limit = page.limit === PROJECT_PREVIEW ? page.limit - loaded : page.limit;
      if (limit <= 0) continue;
      const start = ids.length;
      section.ordered ??= [...section.rows.values()].sort(compare);
      for (const row of section.ordered) {
        if (ids.length >= max || ids.length - start >= limit) break;
        if (!this.sent.has(row.id)) ids.push(row.id);
      }
    }
    return ids;
  }
}
