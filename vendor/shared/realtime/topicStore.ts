/** A renderer has one active cloud identity. Its transport owns the lifetime of these snapshots. */
type Receive = (value: unknown) => void;
const listeners = new Map<string, Set<Receive>>();
const snapshots = new Map<string, unknown>();
const retained = new Set([
  'announcement', 'notifications', 'faqs', 'currency-rates', 'token-cost-presets',
  'title-settings', 'update-sharing', 'devices', 'releases', 'codex-status', 'port-mappings', 'unavailable',
]);

export function publishClientUpdate(topic: string, data: unknown) {
  // A local null marker means the server explicitly rejected this topic as unknown.
  // Keep a real snapshot across reconnects to older nodes, and bootstrap only once.
  if (topic === 'port-mappings' && data === null && snapshots.has(topic)) return;
  // Never retain credentials or replay a previous mutation to a newly opened view.
  if (topic !== 'unavailable') snapshots.delete('unavailable');
  if (retained.has(topic)) snapshots.set(topic, data);
  listeners.get(topic)?.forEach(receive => receive(data));
}

export function clearClientUpdates() {
  snapshots.clear();
  listeners.get('reset')?.forEach(receive => receive(undefined));
}

export function clientUpdateSnapshot(topic: string) {
  return snapshots.get(topic);
}

export function subscribeClientUpdate(topic: string, receive: Receive) {
  const group = listeners.get(topic) ?? new Set<Receive>();
  listeners.set(topic, group);
  group.add(receive);
  if (snapshots.has(topic)) receive(snapshots.get(topic));
  return () => {
    group.delete(receive);
    if (!group.size && listeners.get(topic) === group) listeners.delete(topic);
  };
}

export type Directory = 'notes' | 'boards' | 'workbooks' | 'mind-maps' | 'ssh-profiles' | 'official-usage';

export function subscribeDirectory(directory: Directory, refresh: () => void) {
  return subscribeClientUpdate('directories', value => {
    const changed = (value as { changed?: unknown } | null)?.changed;
    if (Array.isArray(changed) && changed.includes(directory)) refresh();
  });
}
