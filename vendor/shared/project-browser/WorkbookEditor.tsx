import { useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Sheet, SquareFunction } from 'lucide-react';
import type { DocumentTab } from './documents';
import type { BrowserTranslate } from './ProjectTree';
import { cellAddress, columnName, coordinates, emptyCell, lockedCell, type CellEdit, type CellKind } from './workbook';
import './workbook.css';

const ROWS = 32;
const COLUMNS = 8;
const MAX_ROW = 1_048_576;
const MAX_COLUMN = 16_384;
interface Props {
  tab: DocumentTab; disabled: boolean; edit: (edit: CellEdit) => void; t: BrowserTranslate;
}
export function WorkbookEditor({ tab, disabled, edit, t }: Props) {
  const sheets = tab.document!.sheets!;
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState('A1');
  const [nameBox, setNameBox] = useState(selected);
  const input = useRef<HTMLTextAreaElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = sheets[index] ?? sheets[0];
  const drafts = new Map(tab.edits?.filter(change => change.sheet === index).map(change => [change.address, change]));
  const original = sheet.cells[selected];
  const value = drafts.get(selected) ?? original ?? emptyCell;
  const locked = disabled || lockedCell(sheet, selected);
  const { row, column } = coordinates(selected);
  const top = row - (row - 1) % ROWS, left = column - (column - 1) % COLUMNS;
  const rows = Array.from({ length: Math.min(ROWS, MAX_ROW - top + 1) }, (_, i) => top + i);
  const columns = Array.from({ length: Math.min(COLUMNS, MAX_COLUMN - left + 1) }, (_, i) => columnName(left + i));
  const select = (address: string) => { setSelected(address); setNameBox(address); };
  const jump = (r: number, c: number) => {
    select(columnName(Math.max(1, Math.min(c, MAX_COLUMN))) + Math.max(1, Math.min(r, MAX_ROW)));
    viewport.current?.scrollTo(0, 0);
  };
  const update = (kind: CellKind, text: string) => edit({ sheet: index, address: selected, kind, value: text });
  const formula = original?.formula ? '=' + original.formula : undefined;
  return <div className="pf-workbook">
    <div className="pf-cell-bar">
      <input className="pf-address" aria-label={t('client.projectBrowser.go')} value={nameBox} maxLength={10}
        onFocus={e => e.target.select()} onChange={e => setNameBox(e.target.value.toUpperCase())}
        onBlur={() => setNameBox(selected)} onKeyDown={e => {
          if (e.key !== 'Enter' || !cellAddress.test(nameBox)) return;
          const next = coordinates(nameBox);
          if (next.row <= MAX_ROW && next.column <= MAX_COLUMN) { jump(next.row, next.column); input.current?.focus(); }
        }} />
      <SquareFunction size={16} aria-hidden="true" />
      <textarea ref={input} rows={1} value={formula ?? value.value} readOnly={locked} maxLength={32_767}
        aria-label={selected} onChange={e => update(value.kind, e.target.value)} />
      {locked ? <span>{t('client.projectBrowser.readOnly')}</span> :
        <select aria-label={t(value.kind === 'number' ? 'client.configHelp.number' : 'client.shared.text')}
          value={value.kind} onChange={e => update(e.target.value as CellKind, value.value)}>
          <option value="text">{t('client.shared.text')}</option>
          <option value="number">{t('client.configHelp.number')}</option>
        </select>}
    </div>
    <div ref={viewport} className="pf-sheet-grid">
      <table aria-label={sheet.name}><thead><tr><th scope="col"><Sheet size={13} aria-hidden="true" /></th>
        {columns.map(col => <th key={col} scope="col">{col}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r}><th scope="row">{r}</th>{columns.map(col => {
          const addr = col + r, cell = sheet.cells[addr];
          const draft = drafts.get(addr), shown = draft ?? cell;
          const content = shown?.value || (cell?.formula ? '=' + cell.formula : '');
          return <td key={col} data-kind={shown?.kind} data-dirty={!!draft} data-selected={addr === selected}>
            <button type="button" aria-label={addr + (content ? ' ' + content : '')} title={content}
              onClick={() => select(addr)} onDoubleClick={() => input.current?.focus()}>{content}</button></td>;
        })}</tr>)}</tbody>
      </table>
    </div>
    <div className="pf-sheet-nav">
      <div className="pf-sheet-tabs">{sheets.map((s, i) => <button type="button" key={s.name}
        aria-pressed={index === i} onClick={() => { setIndex(i); jump(1, 1); }}>
        <Sheet size={14} aria-hidden="true" />{s.name}</button>)}</div>
      <div className="pf-sheet-pages">
        <button type="button" aria-label={columnName(Math.max(1, left - COLUMNS)) + row} disabled={left === 1}
          onClick={() => jump(row, left - COLUMNS)}><ChevronLeft /></button>
        <button type="button" aria-label={columnName(Math.min(MAX_COLUMN, left + COLUMNS)) + row}
          disabled={left + COLUMNS > MAX_COLUMN} onClick={() => jump(row, left + COLUMNS)}><ChevronRight /></button>
        <button type="button" aria-label={columnName(column) + Math.max(1, top - ROWS)} disabled={top === 1}
          onClick={() => jump(top - ROWS, column)}><ChevronUp /></button>
        <button type="button" aria-label={columnName(column) + Math.min(MAX_ROW, top + ROWS)}
          disabled={top + ROWS > MAX_ROW} onClick={() => jump(top + ROWS, column)}><ChevronDown /></button>
      </div>
    </div>
  </div>;
}
