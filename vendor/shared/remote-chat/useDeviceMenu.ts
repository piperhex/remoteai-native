import { useState } from 'react';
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
