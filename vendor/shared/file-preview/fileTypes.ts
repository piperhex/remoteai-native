/** Static file classification also runs inside the isolated HTML parser, without the application policy runtime. */
export type FilePreviewKind = 'html' | 'markdown' | 'image' | 'pdf' | 'video' | 'audio' | 'workbook';

const extensions: Record<FilePreviewKind, readonly string[]> = {
  html: ['html', 'htm', 'xhtml'],
  markdown: ['md', 'markdown', 'mdown', 'mkd', 'mdx'],
  image: ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico', 'apng'],
  pdf: ['pdf'],
  workbook: ['xlsx'],
  video: ['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov', 'mkv', 'avi', 'mpeg', 'mpg', '3gp', '3g2', 'm2ts', 'wmv', 'flv'],
  audio: ['mp3', 'wav', 'wave', 'm4a', 'aac', 'flac', 'oga', 'opus', 'aif', 'aiff', 'weba'],
};

export function filePreviewKind(path: string): FilePreviewKind | undefined {
  const name = path.split(/[\\/]/).at(-1) ?? '';
  if (!name.includes('.')) return undefined;
  const extension = name.split('.').at(-1)?.toLowerCase();
  return (Object.keys(extensions) as FilePreviewKind[]).find(kind => extensions[kind].includes(extension ?? ''));
}

export const PREVIEW_BYTE_LIMIT = 64 * 1024 * 1024;

export function checkByteLimit(size: number, limit: number) {
  if (!Number.isSafeInteger(size) || size < 0 || size > limit) {
    throw new Error('client.filePreview.tooLarge');
  }
}
