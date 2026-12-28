import { useState } from 'react';
import { useDeviceLinks } from './deviceConnections';
import { chatPhones, computerDetails, currentPhone, type ChatComputer } from './devices';

export type ChooseDevice = (id: string, phone?: ChatComputer) => void;

/** Each level keeps its own search. Going back restores the original results. */
export function useDeviceMenu(phones: readonly ChatComputer[] = []) {
  const [level, setLevel] = useState<{ phone: ChatComputer } | { computer: ChatComputer | null }>();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const target = level && 'phone' in level ? currentPhone(phones, level.phone) : undefined;
  const computer = level && 'computer' in level ? level.computer : undefined;
  const nested = !!level;
  const query = nested ? second : first;
  const keyword = query.trim().toLocaleLowerCase();
  const matches = (item: ChatComputer) =>
    [item.name, computerDetails(item), item.deviceId].some(value => value.toLocaleLowerCase().includes(keyword));
  const open = (phone?: ChatComputer) => { setLevel(phone && { phone }); setSecond(''); };
  const openAgents = (host: ChatComputer | null) => { setLevel({ computer: host }); setSecond(''); };
  const back = () => open();
  const reset = () => { back(); setFirst(''); };
  return { query, setQuery: nested ? setSecond : setFirst, keyword, matches, open, back, reset, nested,
    target, computer, openAgents, phones: nested ? [] : chatPhones(phones).filter(matches) };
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
