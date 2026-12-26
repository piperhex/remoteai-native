export type OfficeFormat = 'docx' | 'pptx';
export type OfficeScriptFormat = OfficeFormat | 'presentation';
export const maxPresentationBytes = 64 * 1024 * 1024;
export const presentationMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const legacyPresentationMime = 'application/vnd.ms-powerpoint';
export const presentationAccept = '.ppt,.pptx';

export function isPresentation(path: string) {
  return /\.pptx?$/i.test(path);
}

export function isPresentationCopy(bytes: Uint8Array) {
  return bytes.length <= maxPresentationBytes
    && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
}

export function presentationCopyName(name: string) {
  return name.replace(/\.pptx?$/i, '') + '.pptx';
}

export function officeFormat(path: string): OfficeFormat | undefined {
  if (isPresentation(path)) return 'pptx';
  if (/\.docx$/i.test(path)) return 'docx';
}
