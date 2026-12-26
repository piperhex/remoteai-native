// Executed only in an opaque sandbox or the native, network-denied WebView.
(() => {
  const host = document.getElementById('editor');
  const native = window.ReactNativeWebView;
  const send = data => native ? native.postMessage(JSON.stringify(data)) : window.parent.postMessage(data, '*');
  const cdn = './offline';
  const ids = ['vditorLuteScript', 'vditorIconScript', 'vditorHljsScript', 'vditorHljsThirdScript',
    'vditorKatexStyle', 'vditorKatexScript', 'vditorKatexChemScript', 'vditorMermaidScript', 'vditorHljsStyle'];
  for (const id of ids) {
    const installed = document.createElement('meta');
    installed.id = id;
    if (id === 'vditorHljsStyle') installed.setAttribute('href', cdn + '/dist/js/highlight.js/styles/github.min.css');
    document.head.appendChild(installed);
  }

  let editor;
  let baseline;
  let sourceOnEntry;
  let isUndoing;
  let mode;
  let composing = false;
  let pageShortcut;
  let updateSplit;
  let reading;
  let markdownSource;
  let previewSource;

  function persist(markdown) {
    if (markdownSource === markdown) return;
    markdownSource = markdown;
    // An empty source clears Vditor's preview without a parse callback, even if the text is then restored.
    if (mode === 'sv' && !/\S/.test(markdown)) previewSource = undefined;
    send({ type: 'input', markdown });
    reading?.edited();
  }

  function editorValue(markdown = editor.getValue()) {
    // Vditor adds a trailing newline even to a completely empty editor. Keep deliberate blank lines.
    if (markdown !== '\n') return markdown;
    const current = editor.getCurrentMode();
    const input = editor.vditor[current].element;
    const empty = current === 'sv' ? input.value === '' : input.matches(':empty');
    return empty ? '' : markdown;
  }

  // A view may reformat lists, table spacing and line endings just by rendering the original.
  function rememberSource() {
    baseline = editorValue();
    sourceOnEntry = { value: baseline, source: markdownSource };
  }

  function changed(value) {
    if (composing || baseline === undefined) return;
    const markdown = editorValue(value);
    if (baseline === markdown) return;
    baseline = markdown;
    if (isUndoing?.() && markdown === sourceOnEntry.value) return persist(sourceOnEntry.source);
    persist(editor.getCurrentMode() === 'sv' ? markdown : noteFormattedTables(editor, markdown));
  }

  function observeMode() {
    if (!editor || baseline === undefined || mode === editor.getCurrentMode()) return;
    // Vditor canonicalizes equivalent Markdown differently when the view changes.
    // Switching modes is a read operation and must not create or fork a version.
    mode = editor.getCurrentMode();
    updateSplit?.();
    if (mode === 'sv') {
      const input = editor.vditor.sv.element;
      const source = input.value === '\n' && markdownSource === '' ? '' : noteFormattedTables(editor, input.value);
      if (source !== input.value) input.value = source;
    }
    rememberSource();
    reading?.modeChanged();
    send({ type: 'mode', mode });
  }

  function flush() {
    if (!editor || composing || baseline === undefined) return;
    observeMode();
    const value = editor.getValue();
    changed(value);
    return value;
  }

  function toggleMode() {
    if (composing) return;
    flush();
    const target = editor.getCurrentMode() === 'sv' ? 'wysiwyg' : 'sv';
    const button = host.querySelector('.vditor-toolbar button[data-mode="' + target + '"]');
    button.dispatchEvent(new CustomEvent(/iPhone/.test(navigator.userAgent) ? 'touchstart' : 'click'));
    observeMode();
  }

  function renderSelection(marker) {
    if (composing || editor.getCurrentMode() !== 'ir') return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const { startContainer, startOffset } = selection.getRangeAt(0);
    const input = startContainer.parentElement?.closest('.vditor-ir [contenteditable="true"]');
    if (!input || startContainer.nodeType !== Node.TEXT_NODE ||
      startContainer.parentElement.closest('.vditor-ir__marker') ||
      !startContainer.data.slice(0, startOffset).endsWith(marker)) return;

    // In the middle of a word, Vditor's leading selection bookmark prevents Markdown parsing.
    // Reparse just the current block with a single trailing caret, then restore the selection.
    const text = selection.toString();
    selection.collapseToEnd();
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const { focusNode: end, focusOffset: offset } = selection;
    if (end?.nodeType !== Node.TEXT_NODE || offset < text.length ||
      end.data.slice(offset - text.length, offset) !== text) return;
    selection.setBaseAndExtent(end, offset - text.length, end, offset);
    end.parentElement.closest('.vditor-ir__node')?.classList.remove('vditor-ir__node--expand');
  }

  function bindFormatting() {
    const markers = { bold: '**', italic: '*', strike: '~~' };
    for (const [action, marker] of Object.entries(markers)) {
      const button = host.querySelector('.vditor-toolbar [data-type="' + action + '"]');
      // Vditor dispatches shortcuts directly on the button and uses touchstart on iPhone.
      button.addEventListener('click', () => renderSelection(marker));
      button.addEventListener('touchstart', () => renderSelection(marker));
    }
  }

  function isLanguageHintKey(event) {
    return ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key) &&
      !event.defaultPrevented && !composing && !event.isComposing && event.keyCode !== 229 &&
      !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  }

  function caretInCodeLanguage(input) {
    const selection = window.getSelection();
    const node = selection?.focusNode;
    const marker = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    return selection?.isCollapsed && marker?.dataset?.type === 'code-block-info' && input.contains(marker);
  }

  function bindCodeLanguageHints() {
    const state = editor.vditor;
    const { hint, ir } = state;
    const current = () => hint.element.querySelector('button.vditor-hint--current');
    // Vditor skips hint navigation without an emoji button or a custom hint provider.
    ir.element.addEventListener('keydown', event => {
      if (hint.element.style.display !== 'block' || !isLanguageHintKey(event)) return;
      if (!caretInCodeLanguage(ir.element)) return;
      const item = current();
      if (!item) return;
      if (event.key === 'Enter') {
        // Accept only an explicit choice, then let Vditor's Enter move the caret into the code.
        if (!item.hasAttribute('aria-current')) return;
        item.click();
        flush();
        return;
      }
      // Filtering replaces these buttons and naturally clears the previous keyboard choice.
      item.removeAttribute('aria-current');
      if (hint.select(event, state)) current().setAttribute('aria-current', 'true');
    }, true);
  }

  function bindDrop(label) {
    // File drags directly over a sandboxed editor do not bubble to the surrounding Notes page.
    // Keep text drags in Vditor. Desktop and native hosts receive their own platform file events.
    function handle(event) {
      const data = event.dataTransfer;
      if (!data || !Array.from(data.types).includes('Files')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!label) return;
      if (event.type === 'drop') {
        delete host.dataset.drop;
        send({ type: 'drop', files: Array.from(data.files) });
      } else {
        data.dropEffect = 'copy';
        host.dataset.drop = label;
      }
    }
    for (const name of ['dragenter', 'dragover', 'drop']) window.addEventListener(name, handle, true);
    window.addEventListener('dragleave', event => {
      if (!event.relatedTarget) delete host.dataset.drop;
    }, true);
  }

  function appearance(settings) {
    const root = document.documentElement;
    root.lang = settings.locale.replace('_', '-');
    root.dataset.theme = settings.dark ? 'dark' : 'light';
    root.classList.toggle('mobile', settings.mobile);
    root.style.fontSize = settings.size + 'px';
    document.getElementById('note-dark').media = settings.dark ? 'all' : 'not all';
    if (settings.palette) {
      for (const key of ['paper', 'ink', 'muted', 'accent', 'line']) {
        if (settings.palette[key]) root.style.setProperty('--' + key, settings.palette[key]);
      }
    }
    if (settings.family) root.style.fontFamily = settings.family;
    editor?.setTheme(settings.dark ? 'dark' : 'classic');
  }

  function noteToolbar(settings) {
    // Suppress Vditor's fixed 3×3 insertion and its built-in Ctrl+M shortcut.
    const table = { name: 'table', prefix: '', hotkey: '' };
    const highlight = noteHighlightTool(settings.highlight, () => {
      if (!composing) toggleNoteHighlight(editor, flush);
    });
    return settings.mobile
      ? ['headings', 'bold', highlight, 'list', 'check', 'code', 'undo', 'edit-mode',
        { name: 'more', toolbar: ['italic', 'strike', 'quote', 'ordered-list', 'link', table, 'redo'] }]
      : ['headings', 'bold', 'italic', 'strike', highlight, 'link', '|', 'list', 'ordered-list', 'check', 'quote',
        'line', 'code', 'inline-code', table, '|', 'undo', 'redo', 'edit-mode'];
  }

  function splitLayout(divider, source, settings) {
    const axis = settings.mobile ? 'height' : 'width';
    const minimumPixels = settings.mobile ? 96 : 160;
    let preferred = settings.splitRatio;
    let ratio;
    let size = 0;
    let min = settings.minNoteSplit;
    function show(value = preferred) {
      const next = Math.max(min, Math.min(1 - min, value));
      if (ratio === next) return;
      ratio = next;
      source.style.setProperty('--note-split', ratio);
      divider.setAttribute('aria-valuenow', Math.round(ratio * 100));
      divider.setAttribute('aria-valuetext', Math.round(ratio * 100) + '%');
    }
    function measure(cancel) {
      const available = source.parentElement.getBoundingClientRect()[axis] - divider.getBoundingClientRect()[axis];
      if (size === available) return;
      cancel();
      size = available;
      if (size <= 0) return;
      // A small window or an open software keyboard must not overwrite a wider layout's preference.
      min = Math.min(0.35, Math.max(settings.minNoteSplit, minimumPixels / size));
      divider.setAttribute('aria-valuemin', Math.round(min * 100));
      divider.setAttribute('aria-valuemax', Math.round((1 - min) * 100));
      show();
    }
    function commit(value) {
      show(value);
      if (preferred === ratio) return;
      preferred = ratio;
      send({ type: 'split', ratio });
    }
    return { measure, show, commit, get ratio() { return ratio; }, get size() { return size; } };
  }

  function followSourceEnd(source) {
    // A narrower textarea wraps more lines. Keep the last visible line in view while editing at the end.
    if (!source.scrollTop && (document.activeElement !== source || source.selectionStart !== source.textLength)) return;
    const style = getComputedStyle(source);
    const bottom = () => source.scrollHeight - source.clientHeight;
    const gap = bottom() - source.scrollTop;
    if (gap > parseFloat(style.paddingBottom) + parseFloat(style.lineHeight)) return;
    const follow = () => { source.scrollTop = bottom() - gap; };
    const resize = new ResizeObserver(follow);
    resize.observe(source);
    return () => {
      resize.disconnect();
      follow();
    };
  }

  function dragSplit(divider, source, layout, mobile) {
    const coordinate = mobile ? 'clientY' : 'clientX';
    const tapTolerance = 4;
    const doubleTapMs = 350;
    let drag;
    let tap;
    const distance = event => event[coordinate] - drag.start;
    function finish() {
      if (!drag) return;
      const { id, stopFollowing } = drag;
      drag = undefined;
      divider.removeAttribute('data-dragging');
      if (divider.hasPointerCapture(id)) divider.releasePointerCapture(id);
      layout.show();
      stopFollowing?.();
    }
    divider.onpointerdown = event => {
      if (drag || !event.isPrimary || event.button !== 0 || layout.size <= 0) return;
      // Keep the source selection and software keyboard in place while moving the divider.
      event.preventDefault();
      // Escape must reach the editor even when a mouse drag starts with focus in the note title.
      if (event.pointerType === 'mouse' && !document.hasFocus()) divider.focus({ preventScroll: true });
      divider.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, start: event[coordinate], ratio: layout.ratio, size: layout.size,
        stopFollowing: followSourceEnd(source) };
      divider.setAttribute('data-dragging', '');
    };
    divider.onpointermove = event => {
      if (drag?.id !== event.pointerId) return;
      layout.show(drag.ratio + distance(event) / drag.size);
    };
    divider.onpointerup = event => {
      if (drag?.id !== event.pointerId) return;
      const delta = distance(event);
      if (event.pointerType === 'touch' && Math.abs(delta) < tapTolerance) {
        if (tap && event.timeStamp - tap < doubleTapMs) {
          layout.commit(0.5);
          tap = undefined;
        } else tap = event.timeStamp;
      } else {
        if (delta) layout.commit(drag.ratio + delta / drag.size);
        tap = undefined;
      }
      finish();
    };
    divider.onpointercancel = divider.onlostpointercapture = event => {
      if (drag?.id === event.pointerId) finish();
    };
    window.addEventListener('blur', finish);
    window.addEventListener('keydown', event => {
      if (drag && event.key === 'Escape') finish();
    }, true);
    return finish;
  }

  function bindSplit(settings) {
    const source = editor.vditor.sv.element;
    const divider = document.createElement('div');
    divider.className = 'note-splitter';
    divider.tabIndex = 0;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-label', settings.dividerLabel);
    divider.setAttribute('aria-orientation', settings.mobile ? 'horizontal' : 'vertical');
    source.id = 'note-source';
    divider.setAttribute('aria-controls', source.id);
    source.after(divider);
    const layout = splitLayout(divider, source, settings);
    const cancel = dragSplit(divider, source, layout, settings.mobile);
    divider.ondblclick = () => layout.commit(0.5);
    divider.onkeydown = event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const [less, more] = settings.mobile ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      const step = 0.05;
      const value = { [less]: layout.ratio - step, [more]: layout.ratio + step, Home: 0, End: 1, Enter: 0.5 };
      if (!Object.hasOwn(value, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      layout.commit(value[event.key]);
    };
    function update() {
      divider.hidden = mode !== 'sv';
      if (divider.hidden) cancel();
      else layout.measure(cancel);
    }
    new ResizeObserver(update).observe(source.parentElement);
    update();
    return update;
  }

  // Native WebViews can't wrap an HTML dialog in the React Native indicator scroll view.
  function nativeIndicator(dialog) {
    function update() {
      if (!dialog.open) return;
      const viewport = dialog.clientHeight;
      const overflow = dialog.scrollHeight - viewport;
      const track = viewport - 4;
      const height = Math.min(track, Math.max(36, track * viewport / dialog.scrollHeight));
      const top = overflow > 0 ? (track - height) * dialog.scrollTop / overflow : 0;
      dialog.style.setProperty('--thumb-height', (overflow > 0 ? height : 0) + 'px');
      dialog.style.setProperty('--thumb-top', (dialog.scrollTop + top + 2) + 'px');
    }
    dialog.dataset.nativeScroll = '';
    dialog.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(() => {
      // Do not include the previous thumb in scrollHeight after a large menu becomes a small picker.
      dialog.style.removeProperty('--thumb-height');
      dialog.style.removeProperty('--thumb-top');
      update();
    }).observe(dialog);
  }

  function initialize(settings) {
    appearance(settings);
    if (editor || settings.markdown === undefined) return;
    bindDrop(settings.dropLabel);
    bindNoteCodeCopy(host, send);
    const labels = settings.readingLabels;
    window.noteCodeCopied = copied => editor.tip(copied ? labels.copied : labels.copyFailed, 1800);
    markdownSource = settings.markdown;
    editor = new window.Vditor(host, {
      i18n: window.noteLocales[settings.locale] || window.noteLocales.en_US,
      mode: settings.mode, toolbar: noteToolbar(settings), value: settings.markdown, tab: '\t',
      placeholder: settings.placeholder,
      cache: { enable: false }, height: '100%', width: '100%', undoDelay: 90, cdn,
      link: { isOpen: false }, image: { isPreview: false },
      theme: settings.dark ? 'dark' : 'classic',
      preview: { theme: { current: '' }, actions: [], render: { media: { enable: false } },
        hljs: { renderMenu: noteCodeMenu(labels.copyCode) },
        markdown: { sanitize: true, toc: false, mark: true }, mode: 'both',
        parse: () => {
          previewSource = editor.vditor.sv.element.value;
          reading?.preview();
        } },
      input: changed,
      after: () => {
        mode = editor.getCurrentMode();
        rememberSource();
        const previewCurrent = () => previewSource === editor.vditor.sv.element.value;
        reading = bindNoteReading({ editor, host, settings, send, composing: () => composing, previewCurrent,
          saved: () => markdownSource });
        updateSplit = bindSplit(settings);
        isUndoing = bindNoteUndo(editor.vditor, host, () => composing, flush);
        bindFormatting();
        bindCodeLanguageHints();
        bindNoteHighlight(editor, host);
        bindNoteIndent(editor, host, flush, () => composing);
        const table = bindNoteTables({
          editor, host, settings, send, composing: () => composing, flush, saved: () => markdownSource,
          previewCurrent,
          // A table can be formatted explicitly without changing the rendered document.
          persist: markdown => {
            persist(markdown);
            rememberSource();
          },
        });
        pageShortcut = bindNoteShortcuts({
          editor, host, settings, table, find: reading.find, toggle: toggleMode, send,
          composing: () => composing, flush,
          save: () => { flush(); send({ type: 'save' }); },
        });
        if (native) document.querySelectorAll('dialog:not(#note-find)').forEach(nativeIndicator);
        // Menu actions and keyboard shortcuts also update the selection in unfocused WebViews.
        const selection = new MutationObserver(observeMode);
        for (const button of host.querySelectorAll('.vditor-toolbar [data-mode]')) {
          selection.observe(button, { attributeFilter: ['class'] });
        }
        for (const input of host.querySelectorAll('[contenteditable="true"], textarea')) {
          // A phone keyboard can otherwise replace the fence language just before Enter confirms the choice.
          input.setAttribute('autocorrect', 'off');
          input.setAttribute('autocapitalize', 'off');
          input.setAttribute('aria-label', settings.label);
          input.setAttribute('role', 'textbox');
          input.setAttribute('aria-multiline', 'true');
        }
        reading.resume();
        bookmark.ready(reading.bookmark);
      },
    });
  }

  host.addEventListener('compositionstart', event => {
    if (!event.target.closest('#note-find')) composing = true;
  }, true);
  host.addEventListener('compositionend', event => {
    if (event.target.closest('#note-find')) return;
    composing = false;
    queueMicrotask(flush);
  }, true);
  host.addEventListener('input', event => {
    const input = event.target;
    // Deleting a selection across blocks can leave several empty paragraphs. Vditor only clears a single one.
    if (!composing && event.inputType?.startsWith('delete') && input.isContentEditable &&
        input.firstElementChild?.matches('p:empty') && !input.querySelector(':not(p:empty)') && !input.textContent) {
      input.replaceChildren();
    }
    // Do not wait for Vditor's undo debounce before handing an edit to durable storage.
    queueMicrotask(flush);
  });
  host.addEventListener('focusin', observeMode);
  host.addEventListener('focusout', flush);
  // Keep the selection in the document so Vditor's delayed undo snapshot cannot refocus it and close a menu.
  host.addEventListener('mousedown', event => {
    if (event.button === 0 && event.target.closest('.vditor-toolbar button')) event.preventDefault();
  });
  bindNoteLinks(host, send);
  window.addEventListener('pagehide', flush);
  const bookmark = bindNoteBookmarks({ host, composing: () => composing, flush, send });
  if (native) window.requestNoteBookmark = bookmark.request;
  window.receiveNote = settings => {
    try { initialize(settings); } catch { send({ type: 'failed' }); }
  };
  if (!native) window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    if (event.data?.type === 'bookmark') bookmark.request(event.data.request);
    if (event.data?.type === 'render') window.receiveNote(event.data);
    if (event.data?.type === 'codeCopyResult') window.noteCodeCopied?.(event.data.copied === true);
    if (['toggle', 'table', 'find'].includes(event.data?.type)) pageShortcut?.(event.data.type);
  });
  send({ type: 'ready' });
})();
