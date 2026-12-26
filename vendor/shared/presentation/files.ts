import { portableFilename } from '../downloads/portableFilename';
import { isPresentation, isPresentationCopy, maxPresentationBytes, presentationCopyName }
  from '../file-preview/office/format';

export type OpenPresentation = { name: string; file: Blob | null };
export type PresentationFile = { name: string; size: number };

export const presentationMiB = maxPresentationBytes / (1024 * 1024);

export function presentationIssue({ name, size }: PresentationFile) {
  if (!isPresentation(name) || !Number.isSafeInteger(size) || size <= 0) return 'client.presentations.invalid';
  if (size > maxPresentationBytes) return 'client.presentations.tooLarge';
}

/** Use one safe filename component on every platform, including when converting a legacy deck. */
export function copyFilename(name: string) {
  const clean = portableFilename(name);
  return portableFilename(presentationCopyName(clean));
}

export function checkPresentationCopy(bytes: Uint8Array) {
  if (!isPresentationCopy(bytes)) throw new Error('client.presentations.invalid');
}
