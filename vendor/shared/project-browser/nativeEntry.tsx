import { createRef } from 'react';
import { fromByteArray } from 'base64-js';
import { createRoot } from 'react-dom/client';
import { ProjectBrowser, type ProjectBrowserHandle } from './ProjectBrowser';
import type { BrowserHostMessage, BrowserSettings } from './nativeBridge';
import type { ProjectBrowserClient } from './protocol';
import { autoSaveDelay } from './preferences';
import type { BrowserHost } from './entryActions';
import { setInterfaceLanguage } from '../localization/interfaceLanguage';
import { displayText } from '../localization/messages';
import { nativeSshTreeOptions } from '../terminal/nativeSshBrowser';
import { TerminalWorkspaceProvider } from '../terminal/TerminalWorkspaceProvider';
import { nativeScriptPanel } from './nativeScripts';
import { readProjectDocument } from './fileTransfer';
import { projectRequestToken } from './requestToken';
import { NativePdfPreview } from './NativePdfPreviewView';
import OfficePreview from '../file-preview/office/OfficePreview';
import { officeFormat, type OfficeScriptFormat } from '../file-preview/office/format';
import { frameDocument } from '../file-preview/office/frameDocument';
import type { NativePdfData } from './nativePdfPreview';
import { checkPreviewSize, filePreviewKind, type PreviewLoader } from '../file-preview/kinds';
import { setChatPolicy, setChatConnectionMode } from '../remote-chat/policy';
import { createNativeSnapshots } from './nativeSnapshots';
import { ProjectDownloadCard } from './views/ProjectDownloadCard';
import { ProjectWorkbookHost } from './ProjectWorkbookEditor';
import { projectPresentationPath } from '../chat/projectPresentation';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    projectBrowserMessage: (message: BrowserHostMessage) => void;
  }
}

const REQUEST_TIMEOUT = 60_000;
const DOWNLOAD_TIMEOUT = 30 * 60_000;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>; action: string; finished: Promise<void>; finish: () => void }>();
let nextId = 0;
const send = (message: unknown) => window.ReactNativeWebView?.postMessage(JSON.stringify(message));
const request = <T,>(action: string, body: object) => new Promise<T>((resolve, reject) => {
  const id = ++nextId;
  let finish!: () => void;
  const finished = new Promise<void>(resolve => { finish = resolve; });
  const timer = setTimeout(() => {
    pending.delete(id); reject(new Error('请求超时，请重试。')); finish();
  }, ['download', 'previewPdf', 'previewOffice', 'savePresentationCopy'].includes(action)
    || (['read', 'save'].includes(action) && 'path' in body && officeFormat(String(body.path)) === 'pptx')
    ? DOWNLOAD_TIMEOUT : REQUEST_TIMEOUT);
  pending.set(id, { resolve: value => resolve(value as T), reject, timer, action, finished, finish });
  send({ type: 'request', id, action, body });
});
const client: ProjectBrowserClient = {
  list: (_cwd, directory, query) => request('list', { directory, query }),
  read: (target, signal) => readProjectDocument(<T,>(input: object) => {
    const body = input as import('./protocol').ProjectFileRead;
    return request<T>(body.window?.cancel ? 'release' : 'read', body);
  }, target, signal, false),
  release: target => request('release', target),
  save: target => request('save', target),
  saveCells: target => request('save', target),
  saveWorkbook: target => request('save', target),
  savePresentation: target => request('save', target),
  mutate: target => request('mutate', target),
};
const blameClient: ProjectBrowserClient = {
  ...client,
  blame: target => request('blame', target),
  timeline: (_cwd, input) => request('fileHistory', input),
};
const loadBinary: PreviewLoader = async (path, { signal, progress }) => {
  const office = officeFormat(path);
  const value = await request<NativePdfData>(office ? 'previewOffice' : 'previewPdf', { path, token: projectRequestToken() });
  signal.throwIfAborted();
  checkPreviewSize(value.size, path, loadBinary.mode);
  const bytes = Uint8Array.from(atob(value.data), character => character.charCodeAt(0));
  checkPreviewSize(bytes.length, path, loadBinary.mode);
  progress(bytes.length, bytes.length);
  return new Blob([bytes], { type: office ? 'application/octet-stream' : 'application/pdf' });
};
const nativeOfficeFrame = async (format: OfficeScriptFormat) => frameDocument({
  format, inline: await request<string>('officeScript', { format }), nonce: projectRequestToken(),
});
const savePresentationCopy = (name: string, bytes: Uint8Array) =>
  request<boolean>('savePresentationCopy', { name, presentationData: fromByteArray(bytes) });
let workbookScript: Promise<string> | undefined;
const loadScript = () => workbookScript ??= request<string>('workbookScript', {}).catch(error => {
  workbookScript = undefined;
  throw error;
});
const host: BrowserHost = {
  copyPath: path => request('copyPath', { path }),
  download: target => request('download', target),
  reference: async entry => { await request('reference', entry); await close(); },
  quoteSelection: async selection => { await request('quoteSelection', selection); await close(); },
};
const element = document.getElementById('root');
if (!element) throw new Error('Missing browser root');
const root = createRoot(element);
const browser = createRef<ProjectBrowserHandle>();
let closing = false;
let currentSettings: BrowserSettings | undefined;
let checkpoints: { cwd: string; publisher: ReturnType<typeof createNativeSnapshots> } | undefined;
window.addEventListener('pagehide', () => checkpoints?.publisher.dispose());
async function close() {
  if (closing) return;
  closing = true;
  if (browser.current && !await browser.current.flushEditors()) {
    closing = false;
    return;
  }
  if (currentSettings) render(currentSettings);
  // Finish writes before disposing the WebView so its saved revisions remain accurate on reopen.
  await Promise.all([...pending.values()]
    .filter(task => ['save', 'mutate', 'savePresentationCopy'].includes(task.action))
    .map(task => task.finished));
  checkpoints?.publisher.dispose();
  send({ type: 'closed', snapshot: browser.current?.snapshot() });
}
function render(input: BrowserSettings) {
  // Restored contents belong to the document store; later settings must not retain another full checkpoint.
  const { snapshot, ...settings } = input;
  currentSettings = settings;
  if (checkpoints?.cwd !== settings.cwd) {
    checkpoints?.publisher.dispose();
    checkpoints = { cwd: settings.cwd, publisher: createNativeSnapshots(settings.cwd, send) };
  }
  if (settings.language) setInterfaceLanguage(settings.language);
  if (settings.pdfPreview) {
    loadBinary.mode = settings.pdfPreview.mode;
    setChatPolicy(settings.pdfPreview.policy);
    setChatConnectionMode(settings.pdfPreview.mode);
  }
  if (settings.themeMode) {
    document.documentElement.dataset.theme = settings.themeMode;
    document.documentElement.style.colorScheme = settings.themeMode;
  }
  for (const [name, value] of Object.entries(settings.theme)) {
    if (/^--[\w-]+$/.test(name)) document.documentElement.style.setProperty(name, value);
  }
  const capabilities = settings.capabilities;
  const actionsHost = capabilities ? { ...host, ...capabilities,
    download: capabilities.canDownload === false ? undefined : host.download,
    reference: capabilities.reference ? host.reference : undefined,
    quoteSelection: capabilities.quoteSelection ? host.quoteSelection : undefined } : host;
  root.render(<TerminalWorkspaceProvider panel={nativeScriptPanel(settings.scripts, send)}>
    <ProjectWorkbookHost.Provider value={{ loadScript, fontScale: settings.fontScale }}>
    <ProjectBrowser key={settings.cwd} ref={browser}
      client={capabilities?.blame ? blameClient : client} cwd={settings.cwd} host={actionsHost}
      renderPreview={props => {
        const format = officeFormat(props.document.path);
        if (format && (props.active || format === 'pptx')) return <OfficePreview key={props.editorVersion} {...props}
          load={loadBinary}
          format={format} loadFrame={nativeOfficeFrame} saveCopy={savePresentationCopy}
          fontScale={settings.fontScale} />;
        if (filePreviewKind(props.document.path) === 'pdf') return <NativePdfPreview {...props} load={loadBinary} />;
        if (props.document.kind === 'binary' || props.document.kind === 'large') {
          return <ProjectDownloadCard file={{ cwd: settings.cwd, path: props.document.path }}
            connected={props.connected} download={actionsHost.download} />;
        }
      }}
      treeOptions={nativeSshTreeOptions({ ...settings, connected: settings.connected && !closing }, send)}
      connected={settings.connected && !closing} t={text => settings.labels[text] ?? displayText(text)}
      initialSnapshot={snapshot} initialPresentation={settings.initialPresentation} runScripts={!!settings.scripts}
      onFullscreenChange={active => send({ type: 'fullscreen', active })}
      onSnapshot={checkpoints.publisher.publish}
      preferences={{ delay: autoSaveDelay(settings.autoSaveDelay),
        change: delay => { send({ type: 'preferences', delay }); render({ ...settings, autoSaveDelay: delay }); } }}
      onClose={() => { void close(); }} />
    </ProjectWorkbookHost.Provider>
  </TerminalWorkspaceProvider>);
}
window.projectBrowserMessage = message => {
  if (message.type === 'settings') { render(message); return; }
  if (message.type === 'snapshotAck') { checkpoints?.publisher.acknowledge(message.id); return; }
  if (message.type === 'close') { browser.current?.requestClose(); return; }
  if (message.type === 'openPresentation') {
    const path = currentSettings?.connected && projectPresentationPath(currentSettings.cwd, message.path);
    if (path && !closing) browser.current?.openFile(path);
    return;
  }
  const task = pending.get(message.id);
  if (!task) return;
  clearTimeout(task.timer); pending.delete(message.id);
  if (message.error) task.reject(new Error(message.error)); else task.resolve(message.data);
  task.finish();
};
send({ type: 'ready' });
