import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import type { MailMessage } from '../../vendor/shared/mailbox/client';
import { formatMailAttachmentSize, MAIL_ATTACHMENT_LIMITS, type MailAttachment } from '../../vendor/shared/mailbox/attachments';
import { formatMailDate, mailSender, mailTones } from '../../vendor/shared/mailbox/presentation';
import { mailFormatLabels } from '../../vendor/shared/mailbox/richText';
import { getLocale, t } from '../i18n';
import { useThemeColor, useThemeMode } from '../theme/store';
import { richMailDocument } from './richDocument/document.generated';
import type { RichDocumentInput } from './richDocument/runtime';

const source = { html: richMailDocument, baseUrl: 'about:blank' };
type Editor = { body: string; html?: string; disabled: boolean; change: (body: string, html: string) => void };
type Reader = { item: MailMessage; source?: string; reply: () => void; download: (file: MailAttachment) => Promise<void> };
const MAX_EDITOR_HEIGHT = 640;

function readerOptions({ item, source }: Reader, theme: 'light' | 'dark'): RichDocumentInput['reader'] {
  const sender = mailSender(item.from);
  const files = item.attachments?.map(file => ({ id: file.id, name: file.name,
    size: file.size === undefined ? '' : formatMailAttachmentSize(file.size),
    action: t('client.mail.downloadAttachment', { name: file.name }), limit: (file.size ?? 0) > MAIL_ATTACHMENT_LIMITS.downloadBytes
      ? t('client.mail.attachmentDownloadLimit', { size: formatMailAttachmentSize(MAIL_ATTACHMENT_LIMITS.downloadBytes) }) : '' }));
  return { title: item.subject || t('client.mail.noSubject'), sender: sender.name,
    files: files?.length ? { items: files, title: t('client.mail.attachments'), queued: t('client.mail.attachmentQueued'),
      failed: t('client.mail.attachmentDownloadFailed') } : undefined,
    address: sender.address !== sender.name ? sender.address : '', initial: sender.initial,
    date: formatMailDate(item.date, getLocale(), 'full'), html: item.html || '', text: item.body,
    avatar: mailTones[sender.tone][theme], source: source ? t('client.mail.sourceAccount', { email: source }) : '',
    truncated: item.truncated ? t('client.mail.truncated') : '', reply: t('client.mail.reply') };
}

function editorOptions(editor: Editor): RichDocumentInput['editor'] {
  return { body: editor.body, html: editor.html, label: t('client.mail.body'), toolbar: t('client.mail.formatting'),
    formats: { bold: t(mailFormatLabels.bold), italic: t(mailFormatLabels.italic),
      underline: t(mailFormatLabels.underline), insertUnorderedList: t(mailFormatLabels.insertUnorderedList),
      insertOrderedList: t(mailFormatLabels.insertOrderedList) } };
}

function followLink(value: string) {
  try {
    const url = new URL(value);
    if (['http:', 'https:', 'mailto:'].includes(url.protocol) && !url.username && !url.password) {
      void Linking.openURL(url.href).catch(() => undefined);
    }
  } catch { /* Invalid or incomplete addresses are inert. */ }
}

export function MailRichContent({ editor, reader }: { editor?: Editor; reader?: Reader }) {
  const view = useRef<WebView>(null);
  const color = useThemeColor();
  const theme = useThemeMode();
  const { fontScale } = useWindowDimensions();
  const [height, setHeight] = useState(230);
  const load = () => {
    const config: RichDocumentInput = {
      style: { color: color('#192d29', 'ink'), line: color('#dce6e0', 'border'), muted: color('#586c65', 'muted'),
        accent: color('#0c7357', 'accent'), surface: color('#fff', 'surface'), size: fontScale },
      language: getLocale(), reader: reader && readerOptions(reader, theme), editor: editor && editorOptions(editor),
    };
    view.current?.injectJavaScript(`window.displayMail(${JSON.stringify(config)});true;`);
  };
  const receive = (raw: string) => {
    let message: Record<string, unknown>;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (reader && message.type === 'reply') reader.reply();
    if (reader && message.type === 'attachment') {
      const file = reader.item.attachments?.find(item => item.id === message.id);
      if (file) {
        const finish = (ok: boolean) => view.current?.injectJavaScript(
          `window.finishMailDownload?.(${JSON.stringify(file.id)}, ${ok});true;`);
        void reader.download(file).then(() => finish(true), () => finish(false));
      }
    }
    if (reader && message.type === 'link' && typeof message.href === 'string') followLink(message.href);
    if (editor && message.type === 'height' && typeof message.height === 'number' && Number.isFinite(message.height)) {
      setHeight(Math.min(MAX_EDITOR_HEIGHT, Math.max(160, Math.ceil(message.height))));
    }
    if (editor && !editor.disabled && message.type === 'change' &&
      typeof message.body === 'string' && typeof message.html === 'string') editor.change(message.body, message.html);
  };
  useEffect(() => {
    view.current?.injectJavaScript(`window.enableMailEditor?.(${!editor?.disabled});true;`);
  }, [editor?.disabled]);
  const handlers = useRef({ load, receive });
  const loaded = useRef(false);
  handlers.current = { load, receive };
  useEffect(() => {
    if (reader && loaded.current) handlers.current.load();
  }, [reader?.item, reader?.source]);
  const documentKey = getLocale() + theme + fontScale;
  const backgroundColor = color('#fff', 'surface');
  const editing = !!editor;
  // Rebuilding the native HTML source during an IME composition can steal focus or reset its selection.
  const document = useMemo(() => <WebView key={documentKey} ref={view} source={source}
      onLoadEnd={() => { loaded.current = true; handlers.current.load(); }} style={{ flex: 1, backgroundColor }} textZoom={100}
      onMessage={event => handlers.current.receive(event.nativeEvent.data)} javaScriptEnabled incognito domStorageEnabled={false}
      originWhitelist={['*']} onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      dataDetectorTypes={['none']} mixedContentMode="never" javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      geolocationEnabled={false} mediaCapturePermissionGrantType="deny" mediaPlaybackRequiresUserAction
      keyboardDisplayRequiresUserAction={false} nestedScrollEnabled={editing} />, [documentKey, backgroundColor, editing]);
  return <View style={reader ? { flex: 1 } : { height }}>{document}</View>;
}
