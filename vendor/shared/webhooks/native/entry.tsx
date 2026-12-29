import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider, theme } from 'antd';
import en from 'antd/locale/en_US';
import ja from 'antd/locale/ja_JP';
import ru from 'antd/locale/ru_RU';
import zh from 'antd/locale/zh_CN';
import 'antd/dist/reset.css';
import '../../appearance/textCaret.css';
import '../../appearance/typography.css';
import { DEFAULT_FONT_SIZE, normalizeFontSize } from '../../appearance/fontSize';
import { setInterfaceLanguage } from '../../localization/interfaceLanguage';
import { WebhookClipboard } from '../Common';
import { INBOX_CHANGED } from '../pending';
import { MOBILE_BACK, WebhookView } from '../WebhookView';
import { createDocumentClient } from './client';
import type { DocumentMessage, HostMessage, Settings } from './protocol';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    nativeWebhookMessage: (message: HostMessage) => void;
  }
}

const locale = { en, ja, ru, zh };
const root = createRoot(document.getElementById('root')!);
const post = (message: DocumentMessage) => window.ReactNativeWebView?.postMessage(JSON.stringify(message));
const bridge = createDocumentClient(post);
const preview = { open: (url: string) => post({ type: 'visit', url }) };

function App({ language, mode, fontScale, active }: Settings) {
  const fontSize = normalizeFontSize(DEFAULT_FONT_SIZE * fontScale);
  useEffect(() => { post({ type: 'mounted' }); }, []);
  return <ConfigProvider locale={locale[language]} theme={{
    algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: { fontSize, colorPrimary: '#0b9b7c', borderRadius: 12,
      fontFamily: "Inter, 'PingFang SC', 'Microsoft YaHei', sans-serif" },
  }}>
    <WebhookClipboard.Provider value={bridge.copy}>
      <WebhookView client={bridge.client} active={active} mobile preview={preview} compose={bridge.compose}
        onBack={() => post({ type: 'close' })}
        onOpenThread={(deviceId, threadId) => post({ type: 'thread', deviceId, threadId })} />
    </WebhookClipboard.Provider>
  </ConfigProvider>;
}

window.nativeWebhookMessage = message => {
  if (message.type === 'reply' || message.type === 'progress') return bridge.receive(message);
  if (message.type !== 'settings') {
    window.dispatchEvent(new Event(message.type === 'back' ? MOBILE_BACK : INBOX_CHANGED));
    return;
  }
  setInterfaceLanguage(message.language);
  const html = document.documentElement;
  html.lang = message.language;
  html.dataset.theme = message.mode;
  html.style.colorScheme = message.mode;
  const size = normalizeFontSize(DEFAULT_FONT_SIZE * message.fontScale);
  html.style.setProperty('--app-font-scale', String(size / DEFAULT_FONT_SIZE));
  root.render(<App {...message} />);
};
post({ type: 'ready' });
