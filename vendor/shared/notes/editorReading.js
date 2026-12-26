// Reading controls live outside Vditor's editable DOM and never become Markdown or undo entries.
const noteReadingIcons = {
  copyCode: 'M8 8h12v13H8zM4 16H3V3h12v1',
  find: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0zM16 16l5 5',
  previous: 'm6 15 6-6 6 6',
  next: 'm6 9 6 6 6-6',
  outline: 'M8 6h13M8 12h9M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  writing: 'M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4M7 12h10',
  close: 'm6 6 12 12M6 18 18 6',
};

function noteReadingButton(container, label, icon) {
  const button = noteControl(container, 'button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', noteReadingIcons[icon]);
    svg.append(path);
    button.append(svg);
  }
  return button;
}

function noteReadingHeader(parent, title, close) {
  const header = noteControl(parent, 'header');
  noteControl(header, 'strong', title);
  noteReadingButton(header, window.VditorI18n.close, 'close').onclick = close;
}

const notePanelPositions = new WeakMap();

// Showing a modal hides the editable copy of a code block and can collapse its selection.
// Restore it before the next keystroke. An outline jump deliberately chooses a new location.
function keepNotePanelSelection(panel, state) {
  const input = state[state.currentMode].element;
  if (document.activeElement !== input) return;
  const position = noteEditSelection(input);
  if (!position) return;
  notePanelPositions.set(input, position);
  const controller = new AbortController();
  function release() {
    controller.abort();
    if (notePanelPositions.get(input) === position) notePanelPositions.delete(input);
  }
  // Escape can remove the open attribute before the browser gives the editor focus again.
  // Restore on focusin so that typing immediately after closing still replaces the selection.
  function resume() {
    if (panel.open) return;
    input.removeEventListener('focusin', resume);
    panel.removeEventListener('close', resume);
    if (document.activeElement !== input) return release();
    restoreNoteEdit(input, position);
    // A new edit or navigation always wins, even in the same frame as closing the panel.
    for (const type of ['keydown', 'beforeinput', 'pointerdown', 'wheel']) {
      input.addEventListener(type, release, { signal: controller.signal, capture: true, passive: true });
    }
    // WebKit scrolls after focusin. Keep the current section through the resulting scroll event.
    requestAnimationFrame(() => {
      if (notePanelPositions.get(input) !== position) return release();
      if (document.activeElement === input) input.scrollTo(position.scroll);
      requestAnimationFrame(release);
    });
  }
  input.addEventListener('focusin', resume);
  panel.addEventListener('close', resume);
}

function noteReadingPanel({ name, title, trigger, send, state }) {
  const panel = noteControl(document.body, 'dialog');
  panel.id = 'note-' + name;
  panel.className = 'note-reading-panel';
  panel.setAttribute('aria-label', title);
  trigger.setAttribute('aria-controls', panel.id);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  noteReadingHeader(panel, title, () => panel.close());
  const inform = open => {
    if (trigger.getAttribute('aria-controls') === panel.id) trigger.setAttribute('aria-expanded', String(open));
    if (window.ReactNativeWebView) send({ type: 'editorDialog', open });
  };
  panel.addEventListener('close', () => inform(false));
  panel.addEventListener('click', event => {
    if (event.target !== panel) return;
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < left || x > right || y < top || y > bottom) panel.close();
  });
  function open() {
    if (state) keepNotePanelSelection(panel, state);
    panel.showModal();
    panel.scrollTop = 0;
    inform(true);
  }
  return { panel, open };
}

// Count Unicode code points, keeping word boundaries and surrogate pairs across batches.
// Yield between batches so selecting or editing a long note never forces a full recount in one frame.
function noteStatistics(text, done) {
  const wordsPerMinute = 250;
  const batch = 32 * 1024;
  const checked = /[ \t>]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[[xX]\](?=\s|$)/y;
  let lineStart = 0;
  let words = 0;
  let characters = 0;
  let lines = text ? 1 : 0;
  let inWord = false;
  let offset = 0;
  let timer;
  function taskMarker() {
    if (text[offset - 2] !== '[' || text[offset] !== ']') return false;
    checked.lastIndex = lineStart;
    return checked.test(text) && checked.lastIndex === offset + 1;
  }
  function count(char) {
    // Like Typora, count full-width forms and arrows individually. Checking a task adds no words.
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\uff01-\uff5e\u2190-\u21ff]/u.test(char)) {
      words++;
      inWord = false;
    } else if (/[\p{L}\p{N}]/u.test(char)) {
      if ((char === 'x' || char === 'X') && taskMarker()) return;
      if (!inWord) words++;
      inWord = true;
    } else if (!/[\p{M}'’.-]/u.test(char)) inWord = false;
  }
  function run() {
    const end = Math.min(text.length, offset + batch);
    while (offset < end) {
      const char = String.fromCodePoint(text.codePointAt(offset));
      offset += char.length;
      characters++;
      if (char === '\n') {
        lineStart = offset;
        lines++;
      }
      count(char);
    }
    if (offset < text.length) timer = setTimeout(run, 0);
    else done({ words, characters, lines, readingTime: Math.ceil(words / wordsPerMinute) });
  }
  run();
  return () => clearTimeout(timer);
}

function noteSelectedText(state) {
  const selection = window.getSelection();
  const input = state[state.currentMode].element;
  if (selection?.rangeCount && !selection.isCollapsed) {
    const node = selection.getRangeAt(0).commonAncestorContainer;
    const section = state.currentMode === 'sv' ? state.preview.previewElement : input;
    if (section.contains(node)) return selection.toString().replaceAll('\u200b', '');
  }
  const active = document.activeElement;
  if (state.currentMode === 'sv' && (active === input || active?.closest('.note-reading'))) {
    return input.value.slice(input.selectionStart, input.selectionEnd);
  }
  return '';
}

function noteStatisticsView(panel, labels) {
  const table = noteControl(panel, 'table');
  const header = table.createTHead().insertRow();
  noteControl(header, 'td');
  noteControl(header, 'th', labels.selection).scope = 'col';
  noteControl(header, 'th', labels.document).scope = 'col';
  const body = table.createTBody();
  const fields = ['words', 'characters', 'lines', 'readingTime'];
  const rows = fields.map(key => {
    const row = body.insertRow();
    noteControl(row, 'th', labels[key]).scope = 'row';
    return { key, selected: row.insertCell(), total: row.insertCell() };
  });
  const format = (key, value) => key === 'readingTime' ? labels.minutes.replace('{minutes}', value) : value;
  return (total, selected) => {
    table.classList.toggle('has-selection', !!selected);
    for (const row of rows) {
      row.total.textContent = total ? format(row.key, total[row.key]) : '…';
      row.selected.textContent = selected ? format(row.key, selected[row.key]) : '';
    }
  };
}

function noteStatisticsPanel({ bar, labels, send, state }) {
  const trigger = noteReadingButton(bar, labels.statistics);
  trigger.className = 'note-statistics-button';
  noteControl(trigger, 'span', labels.words);
  const amount = noteControl(trigger, 'bdi');
  amount.id = 'note-word-count';
  trigger.setAttribute('aria-describedby', amount.id);
  const { panel, open } = noteReadingPanel({ name: 'statistics', title: labels.statistics, trigger, send, state });
  const show = noteStatisticsView(panel, labels);
  function display(total, selected) {
    const words = total?.words ?? '…';
    amount.textContent = selected ? selected.words + ' / ' + words : words;
    trigger.classList.toggle('note-selected', !!selected);
    if (panel.open) show(total, selected);
  }
  return { trigger, panel, open, display };
}

function bindNoteStatistics({ bar, state, labels, send, saved }) {
  const ui = noteStatisticsPanel({ bar, labels, send, state });
  let total;
  let selected;
  let cancelTotal;
  let cancelSelected;
  let timer;
  let frame;
  function update() {
    clearTimeout(timer);
    timer = undefined;
    cancelTotal = noteStatistics(saved(), value => {
      total = value;
      ui.display(total, selected);
    });
  }
  function selection() {
    frame = undefined;
    if (ui.panel.open) return;
    cancelSelected?.();
    const text = noteSelectedText(state);
    cancelSelected = noteStatistics(text, value => {
      selected = text ? value : undefined;
      ui.display(total, selected);
    });
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(selection);
  }
  ui.trigger.onclick = () => {
    if (timer) update();
    selection();
    ui.open();
    ui.display(total, selected);
  };
  document.addEventListener('selectionchange', schedule);
  state.sv.element.addEventListener('select', schedule);
  ui.panel.addEventListener('close', schedule);
  update();
  return () => {
    cancelTotal?.();
    clearTimeout(timer);
    timer = setTimeout(update, 180);
  };
}

function bindNoteReading({ editor, host, settings, send, saved, composing, previewCurrent }) {
  const bar = noteControl(host, 'div');
  bar.className = 'note-reading';
  // Opening a panel must not first collapse the editor's selection.
  bar.addEventListener('mousedown', event => event.preventDefault());
  const context = { bar, state: editor.vditor, labels: settings.readingLabels, send };
  const outline = bindNoteOutline({ ...context, editor, mobile: settings.mobile, previewCurrent });
  const find = bindNoteFind({ ...context, host, mobile: settings.mobile, composing });
  const writing = bindNoteWriting({ ...context, host, writing: settings.writing, composing });
  const statistics = bindNoteStatistics({ ...context, saved });
  const position = bindNotePosition(editor, host);
  return {
    find,
    bookmark: position.bookmark,
    resume() {
      position.resume(settings.position, settings.resume);
      if (previewCurrent()) position.preview();
    },
    edited() {
      statistics();
      outline.edited();
    },
    preview() {
      outline.refresh();
      position.preview();
    },
    modeChanged() {
      writing.refresh();
      outline.refresh();
      position.restore();
    },
  };
}
