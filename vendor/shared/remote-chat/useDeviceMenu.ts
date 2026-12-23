import { useState } from 'react';
import { useDeviceLinks } from './deviceConnections';
import { chatPhones, computerDetails, currentPhone, type ChatComputer } from './devices';

export type ChooseDevice = (id: string, phone?: ChatComputer) => void;

/** Each level keeps its own search. Going back restores the original results. */
export function useDeviceMenu(phones: readonly ChatComputer[] = []) {
  const [target, setTarget] = useState<ChatComputer | 'local'>();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const local = target === 'local';
  const nested = !!target;
  const query = nested ? second : first;
  const keyword = query.trim().toLocaleLowerCase();
  const matches = (item: ChatComputer) =>
    [item.name, computerDetails(item), item.deviceId].some(value => value.toLocaleLowerCase().includes(keyword));
  const open = (phone?: ChatComputer) => { setTarget(phone); setSecond(''); };
  const openLocal = () => { setTarget('local'); setSecond(''); };
  const back = () => open();
  const reset = () => { back(); setFirst(''); };
  return { query, setQuery: nested ? setSecond : setFirst, keyword, matches, open, back, reset, nested, local, openLocal,
    target: local ? undefined : currentPhone(phones, target), phones: nested ? [] : chatPhones(phones).filter(matches) };
}

export type DeviceMenu = ReturnType<typeof useDeviceMenu>;

/** Keep the directory order within each group, using the same live link for placement and the badge. */
export function useDeviceMenuItems(
  phones: readonly ChatComputer[], computers: readonly ChatComputer[], showLinks: boolean,
) {
  const linkFor = useDeviceLinks();
  const items = [...phones, ...computers].map((device, index) => ({
    device, isPhone: index < phones.length, link: showLinks ? linkFor(device) : undefined,
  }));
  if (!showLinks) return items;
  return [...items.filter(item => item.link?.connected), ...items.filter(item => !item.link?.connected)];
}
