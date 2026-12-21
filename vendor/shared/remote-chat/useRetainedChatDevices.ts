import { useState } from 'react';

interface Device { deviceId: string }
interface RetainedDevices { scope: string; ids: string[] }

/** Retain visited chats until disconnected, removed or the signed-in account changes. */
export function useRetainedChatDevices<T extends Device>({ scope, devices, selectedId, requestedId }: {
  scope: string; devices: T[]; selectedId?: string; requestedId?: string;
}) {
  const [retained, setRetained] = useState<RetainedDevices>({ scope, ids: [] });
  const available = new Map(devices.map(device => [device.deviceId, device]));
  const ids = retained.scope === scope ? retained.ids.filter(id => available.has(id)) : [];
  for (const id of [selectedId, requestedId]) {
    if (id && available.has(id) && !ids.includes(id)) ids.push(id);
  }
  if (retained.scope !== scope || ids.length !== retained.ids.length
    || ids.some((id, index) => id !== retained.ids[index])) {
    // Update during render so returning to a device never mounts a temporary replacement chat.
    setRetained({ scope, ids });
  }
  const chats = ids.flatMap(id => {
    const device = available.get(id);
    return device ? [device] : [];
  });
  const release = (id: string) => setRetained(current => current.scope !== scope ? current
    : { scope, ids: current.ids.filter(value => value !== id) });
  return { chats, release };
}
