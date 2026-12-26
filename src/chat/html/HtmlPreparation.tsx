import { useEffect, useRef } from 'react';
import { WebView } from 'react-native-webview';
import type { FileClient } from '../../../vendor/shared/remote-chat/fileDownload';
import { htmlMediaReceiverUrl, htmlPreparationDocument } from './htmlPreparation.generated';
import { nativeHtmlAsset } from './nativeHtmlAsset';
import { readHtmlImageLinks, type HtmlImageLink } from '../../../vendor/shared/file-preview/htmlImageLinks';
import type { HtmlMediaUpdate } from '../../../vendor/shared/file-preview/htmlMedia';

export interface PreparedHtml {
  html: string; failed: boolean; imageLinks?: HtmlImageLink[]; channel: string; hasMedia: boolean;
}
export interface HtmlFileContext { path: string; client: FileClient; threadId: string }
interface Props {
  text: string; context: HtmlFileContext; startMedia: boolean;
  prepared: (result: PreparedHtml) => void;
  update: (media: HtmlMediaUpdate) => void;
  complete: (failed: boolean) => void;
  fail: () => void;
}

const source = { html: htmlPreparationDocument, baseUrl: 'about:blank' };
const hidden = { position: 'absolute' as const, width: 1, height: 1, opacity: 0 };

function useAssetReader(context: HtmlFileContext) {
  const requests = useRef(new Map<number, AbortController>()).current;
  useEffect(() => () => {
    for (const request of requests.values()) request.abort();
    requests.clear();
  }, [requests]);
  return async (reply: Record<string, unknown>, view: WebView) => {
    const { id, path, type } = reply;
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return;
    if (type === 'cancel') {
      requests.get(id)?.abort();
      return;
    }
    if (type !== 'asset' || typeof path !== 'string' || requests.has(id)) return;
    const controller = new AbortController();
    requests.set(id, controller);
    const asset = await nativeHtmlAsset({ ...context, path, signal: controller.signal }).catch(() => undefined);
    requests.delete(id);
    if (controller.signal.aborted) return;
    view.injectJavaScript(`window.htmlAsset(${JSON.stringify({ id, ...asset })}); true;`);
  };
}

function readMediaUpdate(reply: Record<string, unknown>): HtmlMediaUpdate | undefined {
  const { channel, id, attribute, value } = reply;
  if (typeof channel !== 'string' || typeof id !== 'string'
    || typeof attribute !== 'string' || typeof value !== 'string') return;
  return { channel, id, attribute, value };
}

/** Only this inert parser has a native bridge. The visible document receives one-way media updates. */
export function HtmlPreparation({ text, context, startMedia, prepared, update, complete, fail }: Props) {
  const view = useRef<WebView>(null);
  const handleAsset = useAssetReader(context);
  useEffect(() => {
    if (startMedia) view.current?.injectJavaScript('window.startHtmlMedia?.(); true;');
  }, [startMedia]);

  const message = async (data: string) => {
    if (!view.current) return;
    const value: unknown = JSON.parse(data);
    if (!value || typeof value !== 'object') return;
    const reply = value as Record<string, unknown>;
    if (reply.type === 'ready') {
      const input = { text, path: context.path, mediaReceiverUrl: htmlMediaReceiverUrl };
      view.current.injectJavaScript(`window.prepareHtml(${JSON.stringify(input)}); true;`);
    } else if (reply.type === 'prepared' && typeof reply.html === 'string' && typeof reply.channel === 'string') {
      prepared({ html: reply.html, failed: reply.failed === true, imageLinks: readHtmlImageLinks(reply.imageLinks),
        channel: reply.channel, hasMedia: reply.hasMedia === true });
    } else if (reply.type === 'media') {
      const media = readMediaUpdate(reply);
      if (media) update(media);
    } else if (reply.type === 'complete') complete(reply.failed === true);
    else if (reply.type === 'error') fail();
    else await handleAsset(reply, view.current);
  };
  return <WebView ref={view} source={source} style={hidden} containerStyle={hidden}
    accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none"
    originWhitelist={['*']} onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
    onMessage={({ nativeEvent }) => { void message(nativeEvent.data).catch(fail); }} onError={fail}
    javaScriptEnabled allowFileAccess={false} allowFileAccessFromFileURLs={false}
    allowUniversalAccessFromFileURLs={false} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
    setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false} />;
}
