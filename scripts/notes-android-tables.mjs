import assert from 'node:assert/strict';

export function noteTableChecks({ capture, dismissKeyboard, find, input, label, screen, tap }) {
  async function more(cell = false) {
    const buttons = (await screen()).filter(item =>
      item.type.endsWith('Button') && [item.text, item.label].includes(label('tableMore')))
      .sort((a, b) => a.bounds[1] - b.bounds[1]);
    assert.ok(buttons.length && (!cell || buttons.length >= 2));
    const [l, t, r, b] = buttons.at(cell ? -1 : 0).bounds;
    await input('tap', (l + r) >> 1, (t + b) >> 1);
  }

  async function secondHeader() {
    const { type, bounds: [l, t, r, b] } = await find('col2', true);
    if (type !== 'android.widget.EditText') return { x: (l + r) >> 1, y: (t + b) >> 1 };
    // WebView can expose the document as one node. Use the table's toolbar to locate the first row.
    const [, top, , bottom] = (await find(label('tableAlignCenter'), true)).bounds;
    const x = Math.round(l + .42 * (r - l));
    const y = Math.round(bottom + .55 * (bottom - top));
    assert.ok(x < r && y < b);
    return { x, y };
  }

  async function checkToolbar(name) {
    const { x, y } = await secondHeader();
    await input('tap', x, y);
    await dismissKeyboard();
    await tap(label('tableAlignCenter'), true);
    await dismissKeyboard();
    await find(label('tableAlignLeft'), true);
    await find(label('tableAlignRight'), true);
    await capture('toolbar-' + name + '-selected');
    await more(true);
    await find(label('tableAfter'), true);
    await find(label('tableLeft'), true);
    await capture('toolbar-' + name + '-more');
    await input('keyevent', '4');
    await dismissKeyboard();
    await tap(label('tableResize'), true);
    await find('6 × 10', true);
    await capture('toolbar-' + name + '-resize');
    await tap('4 × 5');
    await dismissKeyboard();
    await find('col3', true);
    await capture('toolbar-' + name + '-resized');
    await tap(label('tableDelete'), true);
    await dismissKeyboard();
    assert.ok(!(await screen()).some(item => item.text?.includes('col3')));
    // Restore the original insertion before testing row/column commands.
    await tap('撤销', true);
    await find('col3', true);
    await tap('撤销', true);
    await tap('撤销', true);
    await dismissKeyboard();
    await find('col3', true);
  }

  async function tableMenu(name) {
    const { x, y } = await secondHeader();
    await input('swipe', x, y, x, y, 850);
    await find(label('tableAbove'), true);
    await find(label('tableAfter'), true);
    await find(label('tableLeft'), true);
    await capture('table-' + name + '-long-press');
  }

  async function reopenTablePicker(name) {
    await input('keyevent', '4');
    await dismissKeyboard();
    await more();
    await tap('Ctrl+T', true);
    await find(label('tableInsert'));
    await capture('table-' + name);
    await input('keyevent', '4');
    await dismissKeyboard();
  }

  async function tableBodyMenu(name) {
    const { x, y } = await secondHeader();
    const [, top, , bottom] = (await find(label('highlight'), true)).bounds;
    const bodyY = y + bottom - top;
    await input('swipe', x, bodyY, x, bodyY, 850);
    await find(label('tableDeleteRow'), true);
    await capture('table-' + name + '-body');
    await reopenTablePicker(name + '-reopened');
    await input('swipe', x, bodyY, x, bodyY, 850);
    const first = await find(label('tableAbove'), true);
    const remove = await find(label('tableDeleteRow'), true);
    const middle = (remove.bounds[0] + remove.bounds[2]) >> 1;
    await input('swipe', middle, remove.bounds[1], middle, first.bounds[3], 350);
    await find(label('tableDelete'), true);
    await capture('table-' + name + '-end');
    await reopenTablePicker(name + '-after-scroll');
  }

  async function checkTables(name) {
    await tap('Weekend', true);
    await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_MOVE_HOME');
    await dismissKeyboard();
    await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_T');
    await find(label('tableInsert'));
    await capture('table-' + name + '-shortcut');
    await input('keyevent', '4');
    await find('Weekend', true);
    await more();
    await tap('Ctrl+T', true);
    await find(label('tableRows'), true);
    await capture('table-' + name + '-picker');
    await tap('4 × 3');
    await dismissKeyboard();
    await find('col3', true);
    await capture('table-' + name + '-inserted');
    await checkToolbar(name);
    await tableMenu(name);
    await tap(label('tableAfter'), true);
    await dismissKeyboard();
    await find('col3', true);
    await capture('table-' + name + '-column');
    await tableBodyMenu(name);
    await tap('撤销', true);
    await tap('撤销', true);
    await dismissKeyboard();
    await find('Weekend', true);
    assert.ok(!(await screen()).some(item => item.text?.includes('col3')));
  }

  return checkTables;
}
