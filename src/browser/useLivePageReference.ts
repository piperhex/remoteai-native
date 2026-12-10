import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import type { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { captureRef } from 'react-native-view-shot';
import type { WebView } from 'react-native-webview';
import { useImageAnnotationTarget } from '../../vendor/shared/chat/ImageAnnotations';
import { quoteBrowserPage, type PageCommand } from '../../vendor/shared/browser/references/session';
import { pageInteraction } from './pageInteraction.generated';
import { Toast } from '../components/AppToast';
import { t } from '../i18n';

const noSubscription = () => () => {};
type Pending = { id: string; finish: (value: Record<string, unknown>) => void };

export function useLivePageReference(options: {
  url: string; title: string; webview: RefObject<WebView | null>; page: RefObject<View | null>;
  available: boolean; referenced?: () => void;
}) {
  const target = useImageAnnotationTarget();
  const receiver = useSyncExternalStore(target?.subscribe ?? noSubscription, () => target?.current);
  const pending = useRef<Pending | null>(null);
  const releases = useRef(new Set<() => void>()).current;
  const latest = useRef(options); latest.current = options;
  useEffect(() => () => { releases.forEach(release => release()); releases.clear();
    pending.current?.finish({ error: 'missing' }); }, [releases, options.available]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const run = async (command: PageCommand | { action: 'selectedText' }) => {
    const { available, page, webview } = latest.current;
    const view = webview.current;
    if (!available || !view) throw new Error('market.browserTabUnavailable');
    if (command.action === 'screenshot') {
      if (!page.current) throw new Error('market.browserTabUnavailable');
      const data = await captureRef(page, { format: 'jpg', quality: .72, result: 'base64' });
      return { image: { mimeType: 'image/jpeg', data } };
    }
    if (command.action === 'navigate') {
      view.injectJavaScript('location.assign(' + JSON.stringify(command.url) + ');true;');
      return { dispatched: true };
    }
    if (command.action === 'reload') { view.reload(); return { dispatched: true }; }
    if (command.action === 'stop') { view.stopLoading(); return { stopped: true }; }
    if (pending.current) throw new Error('market.browserFailed');
    const id = randomUUID();
    const args = JSON.stringify({ ...command, snapshotId: id });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.current = null; reject(new Error('market.browserFailed')); }, 9000);
      pending.current = { id, finish: value => {
        clearTimeout(timer); pending.current = null;
        if (value.error) reject(new Error(value.error === 'stale' ? 'market.browserStaleReference' : 'market.browserFailed'));
        else resolve(value);
      } };
      view.injectJavaScript('(()=>{const command=' + args + ';let result;try{result=' + pageInteraction
        + ';}catch{result={error:"failed"}}window.ReactNativeWebView.postMessage(JSON.stringify({browserReply:'
        + JSON.stringify(id) + ',result}));})();true;');
    });
  };
  const receive = (data: string) => {
    if (!pending.current || !data.startsWith('{"browserReply":')) return false;
    try {
      const reply = JSON.parse(data);
      if (reply.browserReply === pending.current.id && reply.result && typeof reply.result === 'object') {
        pending.current.finish(reply.result);
      }
    } catch { /* A page may post unrelated or malformed data. */ }
    return true;
  };
  const reference = receiver?.browser && options.available ? async () => {
    if (!target || target.current !== receiver) return;
    try {
      const added = await quoteBrowserPage({ receiver: receiver.browser!, current: () => target.current === receiver,
        url: options.url, title: options.title, uuid: randomUUID, page: { run, dispose: release => {
          releases.add(release); return () => releases.delete(release);
        } } });
      if (added) options.referenced?.();
    } catch { Toast.fail(t('client.errors.theOperationFailedPleaseTryAgain')); }
  } : undefined;
  const selection = receiver?.browser && options.available ? {
    readSelection: async () => {
      const result = await run({ action: 'selectedText' }) as { selectedText?: string };
      return result.selectedText ?? '';
    },
    quoteSelection: (text: string) => {
      if (!mounted.current || !latest.current.available || latest.current.url !== options.url
        || target?.current !== receiver || !text.trim()) return;
      if (receiver.browser?.add({ messageId: randomUUID(), text, source: 'browser' })) options.referenced?.();
    },
  } : undefined;
  return { receive, reference, selection };
}
