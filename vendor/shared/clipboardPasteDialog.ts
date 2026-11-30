import { uiText } from './localization/uiText';
import { readPastedContent } from './chat/clipboard';
import type { ClipboardReadOptions } from './clipboardPaste';
import './clipboardPasteDialog.css';

let pending: (() => void) | undefined;

function pasteControls() {
  const dialog = document.createElement('dialog');
  dialog.className = 'cs-clipboard-paste';
  dialog.setAttribute('aria-label', uiText('client.projectBrowser.paste'));
  const form = document.createElement('form');
  const label = document.createElement('label');
  const input = document.createElement('textarea');
  const files = document.createElement('p');
  const actions = document.createElement('div');
  const cancel = document.createElement('button');
  const submit = document.createElement('button');
  label.textContent = uiText('client.clipboard.pasteManually');
  input.setAttribute('aria-label', uiText('client.projectBrowser.paste'));
  input.rows = 5; input.autocomplete = 'off'; input.spellcheck = false;
  label.append(input);
  files.setAttribute('role', 'status'); files.hidden = true;
  cancel.type = 'button'; cancel.textContent = uiText('client.accounts.cancel');
  submit.type = 'submit'; submit.textContent = uiText('client.projectBrowser.paste'); submit.disabled = true;
  actions.append(cancel, submit); form.append(label, files, actions); dialog.append(form);
  return { dialog, form, input, files, cancel, submit };
}

function inheritAppearance(dialog: HTMLDialogElement, focused: Element | null) {
  const style = getComputedStyle(focused ?? document.body);
  dialog.style.fontFamily = style.fontFamily;
  dialog.style.fontSize = style.fontSize;
  for (const name of ['--ink', '--panel', '--line', '--accent']) {
    const value = style.getPropertyValue(name);
    if (value) dialog.style.setProperty(name, value);
  }
}

function pastedData(event: ClipboardEvent, rich: boolean): DataTransfer {
  const data = new DataTransfer();
  const source = event.clipboardData;
  data.setData('text/plain', source?.getData('text/plain') ?? '');
  if (rich && source) {
    data.setData('text/html', source.getData('text/html'));
    Array.from(source.files).forEach(file => data.items.add(file));
  }
  return data;
}

/** A real editable field supports keyboard paste and the browser's touch paste menu on HTTP. */
export function requestManualPaste(options: ClipboardReadOptions = {}): Promise<DataTransfer | undefined> {
  pending?.();
  const focused = document.activeElement;
  const controls = pasteControls();
  const { dialog, form, input, files, cancel, submit } = controls;
  inheritAppearance(dialog, focused);
  return new Promise(resolve => {
    let data = new DataTransfer();
    const finish = (value?: DataTransfer) => {
      window.removeEventListener('pagehide', dismiss);
      dialog.remove(); pending = undefined;
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
      resolve(options.isCurrent?.() === false ? undefined : value);
    };
    const dismiss = () => finish();
    pending = dismiss;
    input.onpaste = event => {
      event.preventDefault(); event.stopPropagation();
      data = pastedData(event, Boolean(options.rich));
      input.value = readPastedContent(data).text;
      files.textContent = Array.from(data.files).map(file => file.name).join(', ');
      files.hidden = !data.files.length;
      submit.disabled = !input.value && !data.files.length && !data.getData('text/html');
    };
    input.oninput = () => {
      data = new DataTransfer(); files.hidden = true; submit.disabled = !input.value;
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (submit.disabled) return;
      data.setData('text/plain', input.value); finish(data);
    };
    cancel.onclick = dismiss;
    dialog.oncancel = event => { event.preventDefault(); event.stopPropagation(); dismiss(); };
    window.addEventListener('pagehide', dismiss, { once: true });
    document.body.append(dialog); dialog.showModal(); input.focus();
  });
}
