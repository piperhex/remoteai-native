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

/** Even a rejected path (for example a network share) must not become a search query. */
export function isBrowserFileInput(value: string) {
  return /^["']?(?:file:|[a-z]:(?!\d+(?:[/?#]|$))|\/(?!\/)|\\|\.{1,2}[\\/])/i.test(value.trim());
}

function localFileUrl(input: string) {
  if (/^file:\/\/(?:localhost)?\/(?!\/)/i.test(input) && !input.includes('\\')) return input;
  if (/^[a-z]:[\\/](?![\\/])/i.test(input)) {
    if (/[<>:"|?*]/.test(input.slice(2))) return;
  } else if (!input.startsWith('/') || input.startsWith('//') || input.includes('\\')) return;
  // Encode literal path segments first so a filename like "100%20 #1.pdf" survives URL parsing.
  return fileResourceUrl(input);
}

/** Resolve one pasted absolute path or file URL on the viewing computer, decoding URL escapes only once. */
export function browserFileAddress(value: string): BrowserFileAddress | undefined {
  const input = value.trim().replace(/^(["'])(.*)\1$/, '$2');
  if (/[\x00-\x1f\x7f]/.test(input)) return;
  try {
    const source = localFileUrl(input);
    if (!source) return;
    const url = new URL(source);
    if (url.host || /%2f|%5c/i.test(url.pathname)) return;
    const path = decodeURIComponent(url.pathname).replace(/^\/([a-z]:\/)/i, '$1');
    const name = path.split('/').at(-1);
    if (!name || path.startsWith('//') || /[\x00-\x1f\x7f]/.test(path)) return;
    return { url, path, name };
  } catch { return undefined; }
}
