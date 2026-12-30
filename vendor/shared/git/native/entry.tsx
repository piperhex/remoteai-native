import { useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, theme } from 'antd';
import zh from 'antd/locale/zh_CN';
import en from 'antd/locale/en_US';
import ja from 'antd/locale/ja_JP';
import ru from 'antd/locale/ru_RU';
import 'antd/dist/reset.css';
import 'antd-mobile/es/global';
import '../../appearance/textCaret.css';
import '../../appearance/typography.css';
import '../../remote-chat/views/terminal.css';
import { DEFAULT_FONT_SIZE, normalizeFontSize } from '../../appearance/fontSize';
import { DiffTextContext } from '../../chat/diffText';
import { displayText } from '../../localization/browserClient';
import { setInterfaceLanguage } from '../../localization/interfaceLanguage';
import { GitPanel } from '../views/GitPanel';
import { GitDrawer } from '../views/GitDrawer';
import { GitHostContext } from '../workspace/host';
import { createDocumentClient } from './client';
import type { GitHostMessage, GitSettings } from './protocol';
import type { LogOptions } from '../timeline/logOptions';
import './gitDocument.css';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    nativeGitMessage: (input: GitHostMessage) => void;
  }
}

const post = (text: string) => window.ReactNativeWebView?.postMessage(text);
const notify = (type: 'ready' | 'mounted' | 'closed' | 'hidden') => post(JSON.stringify({ type }));
const bridge = createDocumentClient(post);
const root = createRoot(document.getElementById('root')!);
const locale = { zh, en, ja, ru };
const hide = () => notify('hidden');
const saveLogOptions = (options: LogOptions) => post(JSON.stringify({ type: 'logOptions', options }));

// The shared copy buttons use the browser clipboard API. This document has no network or clipboard permission.
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: bridge.device.copy } });

function App({ options }: { options: GitSettings }) {
  const { language, mode, fontScale, cwd, connected, active, checks, downloads } = options;
  const fontSize = normalizeFontSize(DEFAULT_FONT_SIZE * fontScale);
  const client = useMemo(() => checks ? { ...bridge.client, checks: bridge.checks } : bridge.client, [checks]);
  useEffect(() => { notify('mounted'); }, []);
  return <ConfigProvider locale={locale[language]} theme={{
    algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm, token: { fontSize },
  }}>
    <GitHostContext.Provider value={{ ...bridge.device, logOptions: options.logOptions, saveLogOptions }}>
      <DiffTextContext.Provider value={displayText}>
        <GitDrawer active={active} cwd={cwd} onClose={() => notify('closed')} onHide={hide}
          onVisibilityChange={() => undefined}>
          {visible => <GitPanel key={cwd} client={client} cwd={cwd} connected={connected} active={active && visible}
            onHide={hide}
            onPatch={async commit => {
              if (!downloads) throw new Error('client.git.connectToTheComputerToCreateAPatch');
              await bridge.device.downloadPatch(commit.repository ?? cwd, commit.hash);
            }} />}
        </GitDrawer>
      </DiffTextContext.Provider>
    </GitHostContext.Provider>
  </ConfigProvider>;
}

function back() {
  const visible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
    .reverse().find(node => node.getClientRects().length);
  const popup = visible('.ant-dropdown, .ant-popover, .ant-select-dropdown, .gt-ref-list');
  if (popup) {
    const anchor = visible('.git-toolbar [aria-expanded="true"], .gt-view-options[aria-expanded="true"]');
    if (anchor) anchor.click();
    else {
      // Reset the popup's inside-press state after scrolling or toggling a check box.
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }
    return;
  }
  const modal = visible('.ant-modal-wrap');
  if (modal) {
    modal.querySelector<HTMLElement>('[data-git-back], .ant-modal-close')?.click();
    return;
  }
  const previous = visible('.chat-git button.git-detail-title');
  if (previous) previous.click();
  else hide();
}

let dragStart: number | undefined;
document.addEventListener('touchstart', event => {
  dragStart = event.target instanceof Element && event.target.closest('.ant-drawer-header')
    && event.touches.length === 1 ? event.touches[0].clientY : undefined;
}, { passive: true });
document.addEventListener('touchend', event => {
  if (dragStart !== undefined && event.changedTouches[0]?.clientY - dragStart > 72) hide();
  dragStart = undefined;
}, { passive: true });

window.nativeGitMessage = message => {
  if (message.type === 'reply') { bridge.receive(message); return; }
  if (message.type === 'back') { back(); return; }
  setInterfaceLanguage(message.language);
  const html = document.documentElement;
  html.lang = message.language;
  html.dataset.theme = message.mode;
  html.style.colorScheme = message.mode;
  const size = normalizeFontSize(DEFAULT_FONT_SIZE * message.fontScale);
  html.style.setProperty('--app-font-scale', String(size / DEFAULT_FONT_SIZE));
  html.style.setProperty('--git-document-font', size + 'px');
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
    html.style.setProperty('--git-safe-' + edge, (message.safeArea?.[edge] ?? 0) + 'px');
  }
  root.render(<App options={message} />);
};
notify('ready');
