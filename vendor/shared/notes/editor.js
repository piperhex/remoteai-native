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
  let mode;
  let composing = false;
  let pageShortcut;
  let markdownSource;
  let previewSource;

  function persist(markdown) {
    if (markdownSource === markdown) return;
    markdownSource = markdown;
    send({ type: 'input', markdown });
  }

  function changed(markdown) {
    if (composing || baseline === undefined || baseline === markdown) return;
    baseline = markdown;
    persist(editor.getCurrentMode() === 'sv' ? markdown : noteFormattedTables(editor, markdown));
  }

  function observeMode() {
    if (!editor || baseline === undefined || mode === editor.getCurrentMode()) return;
    // Vditor canonicalizes equivalent Markdown differently when the view changes.
    // Switching modes is a read operation and must not create or fork a version.
    mode = editor.getCurrentMode();
    if (mode === 'sv') {
      const input = editor.vditor.sv.element;
      const source = noteFormattedTables(editor, input.value);
      if (source !== input.value) input.value = source;
    }
    baseline = editor.getValue();
    send({ type: 'mode', mode });
  }

  function flush() {
    if (!editor || composing || baseline === undefined) return;
    observeMode();
    changed(editor.getValue());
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
    markdownSource = settings.markdown;
    editor = new window.Vditor(host, {
      i18n: window.noteLocales[settings.locale] || window.noteLocales.en_US,
      mode: settings.mode, toolbar: noteToolbar(settings), value: settings.markdown,
      placeholder: settings.placeholder,
      cache: { enable: false }, height: '100%', width: '100%', undoDelay: 90, cdn,
      link: { isOpen: false }, image: { isPreview: false },
      theme: settings.dark ? 'dark' : 'classic',
      preview: { theme: { current: '' }, actions: [], render: { media: { enable: false } },
        markdown: { sanitize: true, toc: false, mark: true }, mode: 'both',
        parse: () => { previewSource = editor.vditor.sv.element.value; } },
      input: changed,
      after: () => {
        mode = editor.getCurrentMode();
        baseline = editor.getValue();
        bindFormatting();
        bindNoteHighlight(editor, host);
        const table = bindNoteTables({
          editor, host, settings, send, composing: () => composing, flush, persist, saved: () => markdownSource,
          previewCurrent: () => previewSource === editor.vditor.sv.element.value,
        });
        pageShortcut = bindNoteShortcuts({
          host, settings, table, toggle: toggleMode, send, composing: () => composing,
          save: () => { flush(); send({ type: 'save' }); },
        });
        if (native) document.querySelectorAll('dialog').forEach(nativeIndicator);
        // Menu actions and keyboard shortcuts also update the selection in unfocused WebViews.
        const selection = new MutationObserver(observeMode);
        for (const button of host.querySelectorAll('.vditor-toolbar [data-mode]')) {
          selection.observe(button, { attributeFilter: ['class'] });
        }
        for (const input of host.querySelectorAll('[contenteditable="true"], textarea')) {
          input.setAttribute('aria-label', settings.label);
          input.setAttribute('role', 'textbox');
          input.setAttribute('aria-multiline', 'true');
        }
      },
    });
  }

  host.addEventListener('compositionstart', () => { composing = true; }, true);
  host.addEventListener('compositionend', () => { composing = false; queueMicrotask(flush); }, true);
  // Do not wait for Vditor's undo debounce before handing an edit to durable storage.
  host.addEventListener('input', () => queueMicrotask(flush));
  host.addEventListener('focusin', observeMode);
  host.addEventListener('focusout', flush);
  // Keep the selection in the document so Vditor's delayed undo snapshot cannot refocus it and close a menu.
  host.addEventListener('mousedown', event => {
    if (event.button === 0 && event.target.closest('.vditor-toolbar button')) event.preventDefault();
  });
  host.addEventListener('click', event => {
    if (event.target.closest('a')) event.preventDefault();
  }, true);
  window.addEventListener('pagehide', flush);
  window.receiveNote = settings => {
    try { initialize(settings); } catch { send({ type: 'failed' }); }
  };
  if (!native) window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    if (event.data?.type === 'render') window.receiveNote(event.data);
    if (event.data?.type === 'toggle' || event.data?.type === 'table') pageShortcut?.(event.data.type);
  });
  send({ type: 'ready' });
})();
