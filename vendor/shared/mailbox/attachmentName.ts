const MAX_NAME_BYTES = 255;
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/i;
const encoder = new TextEncoder();

/** Use a single portable path component and preserve the extension on long filenames. */
export function mailAttachmentFilename(original: string) {
  const basename = original.split(/[\\/]/).pop() ?? '';
  let name = basename.replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '_').trim().replace(/^[. ]+|[. ]+$/g, '');
  if (reserved.test(name)) name = '_' + name;
  if (!name) return 'attachment';
  if (encoder.encode(name).length <= MAX_NAME_BYTES) return name;
  const extension = name.match(/\.[a-z\d]{1,16}$/i)?.[0] ?? '';
  const limit = MAX_NAME_BYTES - extension.length;
  let used = 0, result = '';
  for (const char of name) {
    used += encoder.encode(char).length;
    if (used > limit) break;
    result += char;
  }
  return result.replace(/[. ]+$/, '') + extension;
}
