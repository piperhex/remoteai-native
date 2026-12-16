/** Stable identifiers survive language changes in locally saved download history. */
export const noteExportId = 'notes';
export const mapExportId = 'mind-map';
export const workbookExportId = 'workbooks';

export function exportTitleKey(source: { deviceId: string }) {
  if (source.deviceId === noteExportId) return 'client.notes.title';
  if (source.deviceId === workbookExportId) return 'client.workbooks.title';
  if (source.deviceId === mapExportId) return 'client.mindMap.title';
}

export function isNoteExport(source: { deviceId: string; scope: string; path: string }) {
  return source.deviceId === noteExportId && source.scope === 'computer' && source.path.endsWith('.md');
}
