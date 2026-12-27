import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { fromByteArray, toByteArray } from 'base64-js';
import { setInterfaceLanguage } from '../localization/interfaceLanguage';
import { displayText as t } from '../localization/messages';
import { randomUUID } from '../crypto/randomUUID';
import { DEFAULT_FONT_SIZE } from '../appearance/fontSize';
import '../appearance/textCaret.css';
import { frameDocument } from '../file-preview/office/frameDocument';
import { legacyPresentationMime, presentationMime } from '../file-preview/office/format';
import { checkPresentationCopy, copyFilename, presentationIssue, type OpenPresentation, type PresentationFile }
  from './files';
import { presentationChunkBytes as chunkSize, type PresentationHostMessage, type PresentationSettings,
  type PresentationTransferRequest } from './nativeProtocol';
import { PresentationWorkspace, type PresentationHandle } from './PresentationWorkspace';

const root = createRoot(document.getElementById('root')!);
const workspace = createRef<PresentationHandle>();
const host = window as Window & {
  ReactNativeWebView: { postMessage(raw: string): void };
  presentationMessage(message: PresentationHostMessage): void;
};
let current: PresentationSettings | undefined;
let initial: OpenPresentation | undefined;
const pending = new Map<number, {
  timer: ReturnType<typeof setTimeout>;
  resolve(data: unknown): void;
  reject(error: Error): void;
}>();
const timeoutMs = 60_000;
let sequence = 0;
function send(message: object) {
  host.ReactNativeWebView.postMessage(JSON.stringify({ ...message, token: current?.token }));
}
function request<T>(message: PresentationTransferRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('client.filePreview.unavailable'));
    }, timeoutMs);
    pending.set(id, { timer, resolve: value => resolve(value as T), reject });
    send({ ...message, id });
  });
}

async function readFile(): Promise<OpenPresentation> {
  const file = await request<PresentationFile>({ type: 'initial' });
  if (current?.library && file.size === 0 && /\.pptx$/i.test(file.name)) return { name: file.name, file: null };
  const issue = presentationIssue(file);
  if (issue) throw new Error(issue);
  const parts: ArrayBuffer[] = [];
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const data = await request<string>({ type: 'read', offset });
    const bytes = toByteArray(data);
    if (bytes.length !== Math.min(chunkSize, file.size - offset)) throw new Error('client.presentations.invalid');
    parts.push(bytes.slice().buffer);
  }
  const mime = /\.ppt$/i.test(file.name) ? legacyPresentationMime : presentationMime;
  return { name: file.name, file: new File(parts, file.name, { type: mime }) };
}

async function transfer(type: 'write' | 'store', filename: string, bytes: Uint8Array) {
  checkPresentationCopy(bytes);
  const name = copyFilename(filename);
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const data = fromByteArray(bytes.subarray(offset, offset + chunkSize));
    const saved = await request<boolean>({ type, name, size: bytes.length, offset, data });
    if (!saved) return false;
  }
  return true;
}

async function loadFrame() {
  const inline = await request<string>({ type: 'script' });
  return frameDocument({ format: 'presentation', inline, nonce: randomUUID().replaceAll('-', '') });
}

function saveCopy(name: string, bytes: Uint8Array) { return transfer('write', name, bytes); }
function save(name: string, bytes: Uint8Array) { return transfer('store', name, bytes); }
function onDirtyChange(dirty: boolean, name?: string) { send({ type: 'dirty', dirty, name }); }
function onBack() { send({ type: 'close' }); }
function toggleAssistant() { send({ type: 'assistant' }); }

function render(settings: PresentationSettings) {
  const { fontScale, active, mode, theme, assistantOpen } = settings;
  const element = document.documentElement;
  element.dataset.theme = mode;
  element.style.colorScheme = mode;
  element.style.fontFamily = 'system-ui, sans-serif';
  element.style.setProperty('--app-font-scale', String(fontScale));
  for (const [key, value] of Object.entries(theme)) element.style.setProperty(key, value);
  setInterfaceLanguage(settings.language);
  if (!initial) return;
  root.render(<PresentationWorkspace ref={workspace} mobile active={active}
    initial={initial} loadFrame={loadFrame}
    assistant={assistantOpen == null ? undefined : { open: assistantOpen, toggle: toggleAssistant }}
    onSave={settings.library ? save : undefined} saveCopy={saveCopy} onDirtyChange={onDirtyChange}
    onBack={onBack} fontSize={DEFAULT_FONT_SIZE * fontScale} fontScale={fontScale} />);
}

async function openInitial() {
  try {
    initial = await readFile();
    if (!current) throw new Error('client.presentations.invalid');
    render(current);
  } catch {
    root.render(<div className="presentation-page">
      <div className="presentation-bar">
        <button type="button" onClick={onBack}>{t('client.mobile.back')}</button>
      </div>
      <p role="alert" className="file-preview-feedback">{t('client.presentations.invalid')}</p>
    </div>);
  }
}

host.presentationMessage = message => {
  if (message.type === 'settings') {
    const opening = !current;
    current = message;
    render(message);
    if (opening) void openInitial();
    return;
  }
  if (message.type === 'back') return workspace.current ? workspace.current.back() : onBack();
  if (message.type === 'flush') {
    const result = workspace.current?.flush() ?? Promise.resolve(false);
    void result.catch(() => false).then(saved => send({ type: 'flushed', id: message.id, saved }));
    return;
  }
  const task = pending.get(message.id);
  if (!task) return;
  pending.delete(message.id);
  clearTimeout(task.timer);
  if (message.error) task.reject(new Error(message.error));
  else task.resolve(message.data);
};
send({ type: 'ready' });
