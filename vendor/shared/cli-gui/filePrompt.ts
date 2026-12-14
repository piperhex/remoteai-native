import type { AttachmentReference } from '../conversation/attachmentTypes';

export function externalPrompt(text: string, references: AttachmentReference[] = []) {
  // File references already resolved on the target computer are portable across the three CLIs.
  const paths = references.map(item => {
    if (item.data !== undefined || !item.path || (item.kind !== 'file' && item.kind !== 'folder')) {
      throw new Error('client.cliGui.unsupportedContent');
    }
    return '@' + JSON.stringify(item.path);
  });
  return [text, ...paths].filter(Boolean).join('\n');
}
