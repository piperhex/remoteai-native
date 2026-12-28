import { browserUrl } from '../browser/data/model';

/** Copy the address used for the request verbatim, including the order and encoding of signed parameters. */
export function downloadUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\/[^/?#]/i.test(value)) return;
  const address = value.split('#', 1)[0];
  if (/[\s\\\u0000-\u001f\u007f]/.test(address) || !browserUrl(address)) return;
  return address;
}
