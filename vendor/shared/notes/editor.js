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

  function changed(markdown) {
    if (composing || baseline === undefined || baseline === markdown) return;
    baseline = markdown;
    send({ type: 'input', markdown });
  }

  function observeMode() {
    if (!editor || baseline === undefined || mode === editor.getCurrentMode()) return;
    // Vditor canonicalizes equivalent Markdown differently when the view changes.
    // Switching modes is a read operation and must not create or fork a version.
    mode = editor.getCurrentMode();
    baseline = editor.getValue();
  }

  function flush() {
    if (!editor || composing || baseline === undefined) return;
    observeMode();
    changed(editor.getValue());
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

  function initialize(settings) {
    appearance(settings);
    if (editor || settings.markdown === undefined) return;
    const mobile = settings.mobile;
    const toolbar = mobile
      ? ['headings', 'bold', 'list', 'check', 'code', 'undo', 'edit-mode',
        { name: 'more', toolbar: ['italic', 'strike', 'quote', 'ordered-list', 'link', 'table', 'redo'] }]
      : ['headings', 'bold', 'italic', 'strike', 'link', '|', 'list', 'ordered-list', 'check', 'quote',
        'line', 'code', 'inline-code', 'table', '|', 'undo', 'redo', 'edit-mode'];
    editor = new window.Vditor(host, {
      i18n: window.noteLocales[settings.locale] || window.noteLocales.en_US,
      mode: 'ir', toolbar, value: settings.markdown, placeholder: settings.placeholder,
      cache: { enable: false }, height: '100%', width: '100%', undoDelay: 90, cdn,
      link: { isOpen: false }, image: { isPreview: false },
      theme: settings.dark ? 'dark' : 'classic',
      preview: { theme: { current: '' }, actions: [], maxWidth: 840, render: { media: { enable: false } },
        markdown: { sanitize: true, toc: false }, mode: mobile ? 'editor' : 'both' },
      input: changed,
      after: () => {
        mode = editor.getCurrentMode();
        baseline = editor.getValue();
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
  host.addEventListener('click', event => {
    if (event.target.closest('a')) event.preventDefault();
  }, true);
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      flush();
      send({ type: 'save' });
    }
  }, true);
  window.addEventListener('pagehide', flush);
  window.receiveNote = settings => {
    try { initialize(settings); } catch { send({ type: 'failed' }); }
  };
  if (!native) window.addEventListener('message', event => {
    if (event.source === window.parent && event.data?.type === 'render') window.receiveNote(event.data);
  });
  send({ type: 'ready' });
})();
