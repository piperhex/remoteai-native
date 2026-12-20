import { useState } from 'react';
import { chatPhones, computerDetails, currentPhone, type ChatComputer } from './devices';

export type ChooseDevice = (id: string, phone?: ChatComputer) => void;

/** Both levels keep their own search. Back restores the phone search, including on a narrow screen. */
export function useDeviceMenu(phones: readonly ChatComputer[] = []) {
  const [target, setTarget] = useState<ChatComputer>();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const query = target ? second : first;
  const keyword = query.trim().toLocaleLowerCase();
  const matches = (item: ChatComputer) =>
    [item.name, computerDetails(item), item.deviceId].some(value => value.toLocaleLowerCase().includes(keyword));
  const open = (phone?: ChatComputer) => { setTarget(phone); setSecond(''); };
  const back = () => open();
  const reset = () => { back(); setFirst(''); };
  return { query, setQuery: target ? setSecond : setFirst, keyword, matches, open, back, reset,
    target: currentPhone(phones, target), phones: target ? [] : chatPhones(phones).filter(matches) };
}

export type DeviceMenu = ReturnType<typeof useDeviceMenu>;
