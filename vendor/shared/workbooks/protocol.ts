/** The host owns file identity and durable storage. The editor only receives the active workbook. */
export const workbookActions = ['back', 'create', 'import', 'export', 'rename', 'delete', 'save', 'saveCopy'] as const;
export type WorkbookAction = typeof workbookActions[number];
export const formulaNames = [
  'SUBSTITUTE', 'SUBTOTAL', 'MAX', 'MIN', 'COUNT', 'COUNTA', 'COUNTIFS', 'TODAY',
  'SUM', 'SUMIF', 'SUMIFS', 'SUMPRODUCT', 'AVERAGE', 'IF', 'IFERROR', 'COUNTIF', 'VLOOKUP', 'XLOOKUP',
  'INDEX', 'MATCH', 'ROUND', 'LET', 'YEAR', 'DATE', 'TEXTJOIN', 'FILTER', 'UNIQUE', 'SORT', 'SEQUENCE',
] as const;
export type EditorLabel = WorkbookAction | 'undo' | 'redo' | 'saved' | 'saving' | 'more' | 'file' | 'opening'
  | 'menu' | 'preview';
export interface EditorPreferences {
  locale: string;
  mobile: boolean;
  dark: boolean;
  scale: number;
  labels: Record<EditorLabel, string>;
  functions: Record<string, string>;
}
export type WorkbookInput = {
  type: 'open';
  key: string;
  name: string;
  bytes?: Uint8Array;
  sheet?: number;
  preview?: 'embedded' | 'recent';
  /** The project file tab provides the title and saves to the source file. */
  project?: boolean;
};
export type EditorCommand = WorkbookInput
  | { type: 'close' }
  | { type: 'settings'; settings: EditorPreferences }
  | { type: 'rename'; key: string; name: string }
  | { type: 'editable'; key: string; enabled: boolean }
  | { type: 'saved'; key: string; revision: number }
  | { type: 'flush'; key: string; request: number };

export type EditorSnapshot = {
  type: 'snapshot';
  key: string;
  revision: number;
  request?: number;
  sheet: number;
  bytes?: Uint8Array;
};
export type EditorEvent = EditorSnapshot
  | { type: 'ready' }
  | { type: 'opened'; key: string; sheet: number }
  | { type: 'dirty'; key: string }
  | { type: 'draft'; key: string; editing: boolean }
  | { type: 'action'; key: string; action: WorkbookAction }
  | { type: 'failed'; key: string; reason: 'importFailed' | 'blocked' | 'saveFailed'; request?: number };
