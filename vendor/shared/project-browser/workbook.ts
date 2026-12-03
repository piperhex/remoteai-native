export type CellKind = 'text' | 'number';
export interface CellValue { kind: CellKind; value: string }
export interface WorkbookCell extends CellValue { readOnly: boolean; formula?: string }
export interface WorkbookSheet { name: string; readOnly: boolean; locked: string[]; cells: Record<string, WorkbookCell> }
export interface CellEdit extends CellValue { sheet: number; address: string }
export interface WorkbookSave { cwd: string; path: string; revision: string; edits: CellEdit[] }

export const emptyCell: CellValue = { kind: 'text', value: '' };
export const cellAddress = /^[A-Z]{1,3}[1-9]\d{0,6}$/;
export function coordinates(address: string) {
  let column = 0;
  let i = 0;
  while (i < address.length && address.charCodeAt(i) >= 65 && address.charCodeAt(i) <= 90) {
    column = 26 * column + address.charCodeAt(i++) - 64;
  }
  return { row: Number(address.slice(i)), column };
}
export function columnName(column: number): string {
  let name = '';
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}
export function lockedCell(sheet: WorkbookSheet, address: string) {
  if (sheet.readOnly || sheet.cells[address]?.readOnly) return true;
  const { row, column } = coordinates(address);
  return sheet.locked.some(range => {
    const [first, last = first] = range.split(':');
    const low = coordinates(first), high = coordinates(last);
    return row >= low.row && row <= high.row && column >= low.column && column <= high.column;
  });
}
export function validCellEdits(value: unknown): value is CellEdit[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 1024 && value.every(edit =>
    edit && Number.isSafeInteger(edit.sheet) && edit.sheet >= 0 && typeof edit.address === 'string'
    && cellAddress.test(edit.address) && (edit.kind === 'text' || edit.kind === 'number')
    && typeof edit.value === 'string' && edit.value.length <= 32_767);
}
export function differs(sheets: WorkbookSheet[], edit: CellEdit) {
  const cell = sheets[edit.sheet]?.cells[edit.address] ?? emptyCell;
  return cell.value !== edit.value || cell.kind !== edit.kind;
}
