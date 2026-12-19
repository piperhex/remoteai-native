import { MAIL_FORMAT_COMMANDS, sanitizeMailHtml } from '../../../vendor/shared/mailbox/richText';
import { renderMailBody } from '../../../vendor/shared/mailbox/messageBody';
import { fitMailTemplate } from '../../../vendor/shared/mailbox/fitMailTemplate';
import type { MailAddressField } from '../../../vendor/shared/mailbox/participants';
import { renderFiles, type ReaderFiles } from './attachments';

type Format = typeof MAIL_FORMAT_COMMANDS[number];
export interface RichDocumentInput {
  style: { color: string; muted: string; surface: string; line: string; accent: string; size: number;
    canvas: string; tint: string };
  language: string;
  reader?: { title: string; fields: MailAddressField[]; initial: string; source: string; date: string;
    avatar: readonly [string, string]; html: string; text: string; truncated: string; reply: string; files?: ReaderFiles };
  editor?: { body: string; html?: string; label: string; toolbar: string; formats: Record<Format, string> };
}
type EditorInput = NonNullable<RichDocumentInput['editor']>;
type ReaderInput = NonNullable<RichDocumentInput['reader']>;
const bridge = window as Window & {
  ReactNativeWebView?: { postMessage: (value: string) => void };
  displayMail?: (input: RichDocumentInput) => void; enableMailEditor?: (enabled: boolean) => void;
  finishMailDownload?: (id: string, queued: boolean) => void;
};

function post(data: Record<string, unknown>) { bridge.ReactNativeWebView?.postMessage(JSON.stringify(data)); }
function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const item = document.createElement(tag);
  item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}
function lineIcon(path: string) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const strokes = document.createElementNS(icon.namespaceURI, 'path');
  strokes.setAttribute('d', path);
  icon.append(strokes);
  return icon;
}
function renderField(group: MailAddressField) {
  const field = node('div', 'mail-contact-field');
  field.dataset.field = group.field;
  const list = node('dd', '');
  const people = group.people.map(({ name, email }) => {
    const person = node('span', 'mail-person');
    person.append(node('bdi', '', name));
    if (email) {
      const address = node('span', '', email);
      address.dir = 'ltr';
      person.append(' ', address);
    }
    return person;
  });
  list.append(...people.slice(0, group.visible));
  if (group.more) {
    const toggle = node('button', 'mail-address-toggle', group.more);
    const extra = people.slice(group.visible);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      const expanded = toggle.getAttribute('aria-expanded') !== 'true';
      if (expanded) toggle.before(...extra);
      else extra.forEach(person => person.remove());
      toggle.textContent = expanded ? group.less : group.more;
      toggle.setAttribute('aria-expanded', String(expanded));
    };
    list.append(toggle);
  }
  field.append(node('dt', '', group.label), list);
  return field;
}

function renderHeader(mail: ReaderInput) {
  const sender = node('header', 'mail-from');
  const initial = node('span', 'mail-avatar', mail.initial);
  initial.setAttribute('aria-hidden', 'true');
  if (!mail.initial) initial.append(lineIcon('M3 5h18v14H3z M3 6l9 7 9-7'));
  [initial.style.backgroundColor, initial.style.color] = mail.avatar;
  const meta = node('dl', 'mail-contacts');
  meta.append(...mail.fields.map(renderField));
  sender.append(initial, meta);
  if (mail.date) sender.append(node('time', '', mail.date));
  if (mail.source) sender.append(node('small', 'mail-received-by', mail.source));
  return sender;
}

let stopFitting: (() => void) | undefined;
function renderReader(mail: ReaderInput) {
  const title = node('h1', 'subject', mail.title);
  const article = node('article', 'prose');
  article.innerHTML = renderMailBody(mail.text, mail.html);
  article.addEventListener('click', event => {
    const anchor = event.target instanceof Element && event.target.closest('a[href]');
    if (!anchor) return;
    event.preventDefault();
    if (event.isTrusted) post({ type: 'link', href: anchor.getAttribute('href') });
  });
  const footer = node('footer', 'actions');
  const reply = node('button', 'reply', mail.reply);
  reply.prepend(lineIcon('m9 5-6 6 6 6M3 11h10a8 8 0 0 1 8 8'));
  reply.onclick = () => post({ type: 'reply' });
  footer.append(reply);
  document.body.className = 'letter';
  document.body.replaceChildren(title, renderHeader(mail), article);
  if (mail.truncated) document.body.append(node('p', 'muted', mail.truncated));
  if (mail.files) {
    const files = renderFiles(mail.files, id => post({ type: 'attachment', id }));
    bridge.finishMailDownload = files.finish;
    document.body.append(files.section);
  }
  document.body.append(footer);
  stopFitting = fitMailTemplate(article);
}

function formatIcon(command: Format) {
  if (command === 'bold' || command === 'italic' || command === 'underline') {
    return node('span', '', command[0].toUpperCase());
  }
  const marks = command === 'insertOrderedList'
    ? 'M3 4h1v5m-1 0h2m-2 6c0-2 4-2 4 0 0 1-2 2-4 5h4'
    : 'M4 6h.01M4 12h.01M4 18h.01';
  return lineIcon(marks + 'M10 6h11M10 12h11M10 18h11');
}
function createToolbar(input: EditorInput, area: HTMLElement, publish: () => void) {
  const toolbar = node('div', 'toolbar');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', input.toolbar);
  let selection: Range | undefined;
  function remember() {
    const current = document.getSelection();
    if (current?.rangeCount && area.contains(current.anchorNode)) selection = current.getRangeAt(0).cloneRange();
    for (const button of toolbar.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(document.queryCommandState(button.value)));
    }
  }
  document.addEventListener('selectionchange', remember);
  for (const command of MAIL_FORMAT_COMMANDS) {
    const button = node('button', command);
    const icon = formatIcon(command);
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon, node('span', 'srOnly', input.formats[command]));
    button.value = command;
    button.setAttribute('aria-label', input.formats[command]);
    button.title = input.formats[command];
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => {
      area.focus();
      if (selection && area.contains(selection.commonAncestorContainer)) {
        const current = document.getSelection();
        current?.removeAllRanges();
        current?.addRange(selection);
      }
      document.execCommand(command);
      remember();
      publish();
    };
    toolbar.append(button);
  }
  remember();
  return toolbar;
}

function renderEditor(input: EditorInput) {
  const area = node('div', 'prose editor');
  area.contentEditable = 'true';
  area.setAttribute('role', 'textbox');
  area.setAttribute('aria-multiline', 'true');
  area.setAttribute('aria-label', input.label);
  area.dataset.placeholder = input.label;
  if (input.html) area.innerHTML = sanitizeMailHtml(input.html);
  else area.innerText = input.body;
  // Formatting a selection need not produce a text input event in every WebView.
  // Send the final markup even when the user immediately taps Send after formatting.
  let previousMarkup = area.innerHTML;
  const publish = () => {
    const markup = area.innerHTML;
    if (markup === previousMarkup) return;
    previousMarkup = markup;
    post({ type: 'change', body: area.innerText, html: sanitizeMailHtml(markup) });
  };
  const toolbar = createToolbar(input, area, publish);
  area.onpaste = event => {
    event.preventDefault();
    const rich = event.clipboardData?.getData('text/html');
    if (rich) document.execCommand('insertHTML', false, sanitizeMailHtml(rich));
    else document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? '');
  };
  area.ondrop = event => event.preventDefault();
  area.oninput = publish;
  // Android accessibility services can replace editable text without dispatching an input event.
  new MutationObserver(publish).observe(area, { childList: true, characterData: true, subtree: true });
  bridge.enableMailEditor = enabled => {
    area.contentEditable = String(enabled);
    toolbar.querySelectorAll('button').forEach(button => { button.disabled = !enabled; });
  };
  document.body.className = 'compose';
  document.body.replaceChildren(toolbar, area);
}

bridge.displayMail = input => {
  stopFitting?.();
  stopFitting = undefined;
  const root = document.documentElement;
  root.lang = input.language;
  for (const [key, value] of Object.entries(input.style)) root.style.setProperty('--' + key, String(value));
  if (input.reader) renderReader(input.reader);
  if (input.editor) renderEditor(input.editor);
};
