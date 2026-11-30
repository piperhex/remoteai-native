import { requestManualPaste } from './clipboardPasteDialog';

export interface ClipboardReadOptions {
  rich?: boolean;
  manual?: boolean;
  isCurrent?: () => boolean;
}

export class ClipboardPasteCancelledError extends Error {}

/** Read only the accessing device's clipboard. Never substitute a connected computer's clipboard. */
export async function readClipboardData(options: ClipboardReadOptions = {}): Promise<DataTransfer | undefined> {
  try {
    const clipboard = navigator.clipboard;
    if (!clipboard) throw new Error('clipboard-read-unavailable');
    if (!options.rich || !clipboard.read) {
      if (!clipboard.readText) throw new Error('clipboard-read-unavailable');
      const text = await clipboard.readText();
      const data = new DataTransfer();
      data.setData('text/plain', text);
      return options.isCurrent?.() === false ? undefined : data;
    }
    const items = await clipboard.read();
    const data = new DataTransfer();
    for (const item of items) await appendClipboardItem(data, item);
    return options.isCurrent?.() === false ? undefined : data;
  } catch (error) {
    if (options.manual === false) throw error;
    if (options.isCurrent?.() === false) return undefined;
    return requestManualPaste(options);
  }
}

export async function readClipboardText(options: ClipboardReadOptions = {}): Promise<string | undefined> {
  return (await readClipboardData({ ...options, rich: false }))?.getData('text/plain');
}

async function appendClipboardItem(data: DataTransfer, item: ClipboardItem) {
  for (const type of item.types) {
    if (type !== 'text/plain' && type !== 'text/html' && !type.startsWith('image/')) continue;
    const blob = await item.getType(type);
    if (type.startsWith('text/')) data.setData(type, await blob.text());
    else data.items.add(new File([blob], 'clipboard-image', { type }));
  }
}
