import type { EditableResource } from '../browser/discardResources';

export function fileResourceUrl(path: string) {
  const normalized = path.replace(/\\/g, '/');
  const encoded = normalized.split('/').map(encodeURIComponent).join('/').replace(/^([a-z])%3A/i, '$1:');
  return `file://${normalized.startsWith('/') ? '' : '/'}${encoded}`;
}

export interface BrowserFileAddress extends EditableResource {
  url: URL;
  path: string;
  name: string;
  file?: File;
}

/** A pasted Chrome file URL identifies a file on the viewer's computer. Decode its path exactly once. */
export function browserFileAddress(value: string): BrowserFileAddress | undefined {
  value = value.trim();
  if (!/^file:\/\/(?:localhost)?\/(?!\/)/i.test(value) || /[\\\x00-\x1f]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.host || /%2f|%5c/i.test(url.pathname)) return;
    const path = decodeURIComponent(url.pathname).replace(/^\/([a-z]:\/)/i, '$1');
    const name = path.split('/').at(-1);
    if (!name || path.startsWith('//') || /[\x00-\x1f\x7f]/.test(path)) return;
    return { url, path, name };
  } catch { return undefined; }
}
