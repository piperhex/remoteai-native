// A browser creates a new browsing context when an iframe changes documents. Carry the readable
// page's current address, ordinary form edits and scroll position across that one remount.
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
interface Edit { key: string; value: string; checked?: boolean; selected?: boolean[] }
interface FrameState { requested: string; url: string; edits: Map<number, Edit>; x: number; y: number }
const selector = 'input,textarea,select';
const readableTypes = new Set(['text', 'search', 'email', 'tel', 'url', 'number', 'radio', 'checkbox',
  'textarea', 'select-one', 'select-multiple']);
const pending = new WeakMap<Document, Map<string, FrameState>>();
const identity = (field: Control) => JSON.stringify([field.type, field.name, field.id]);

export function carryBrowserFrame(id: string, from: Document, to: Document) {
  const frame = from.getElementById(`page-${id}`)?.querySelector<HTMLIFrameElement>('iframe[data-browser-frame]');
  const doc = frame?.contentDocument;
  const view = doc?.defaultView;
  if (!frame || !doc || !view || doc.URL === 'about:blank') return;
  const edits = new Map<number, Edit>();
  doc.querySelectorAll<Control>(selector).forEach((field, index) => {
    if (!readableTypes.has(field.type) || /(?:^|\s)(cc-|one-time-code|.*password)/.test(field.autocomplete)) return;
    const choice = field.type === 'checkbox' || field.type === 'radio';
    edits.set(index, { key: identity(field), value: field.value,
      checked: choice ? (field as HTMLInputElement).checked : undefined,
      selected: field.tagName === 'SELECT' ? [...(field as HTMLSelectElement).options].map(o => o.selected) : undefined });
  });
  const states = pending.get(to) ?? new Map<string, FrameState>();
  states.set(id, { requested: frame.dataset.browserFrame!, url: doc.URL, edits, x: view.scrollX, y: view.scrollY });
  pending.set(to, states);
}

export function takeBrowserFrame(doc: Document, id: string, requested: string) {
  const states = pending.get(doc), saved = states?.get(id);
  states?.delete(id);
  return saved?.requested === requested ? saved : undefined;
}

export function transferredAddress(doc: Document, id: string, requested: string) {
  const state = pending.get(doc)?.get(id);
  return state?.requested === requested ? state.url : undefined;
}

export function restoreBrowserFrame(doc: Document, saved: FrameState) {
  if (doc.URL !== saved.url) return;
  doc.querySelectorAll<Control>(selector).forEach((field, index) => {
    const edit = saved.edits.get(index);
    if (!edit || identity(field) !== edit.key) return;
    if (edit.selected && field.tagName === 'SELECT') {
      [...(field as HTMLSelectElement).options].forEach((option, i) => { option.selected = !!edit.selected?.[i]; });
    } else if (edit.checked !== undefined) (field as HTMLInputElement).checked = edit.checked;
    else field.value = edit.value;
  });
  doc.defaultView?.scrollTo(saved.x, saved.y);
}
