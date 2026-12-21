import { useLayoutEffect, useMemo, useRef } from 'react';
import { DEFAULT_FONT_SIZE, useGlobalFontSize } from '../appearance/fontSize';
import { randomUUID } from '../crypto/randomUUID';
import { hostedFrameNonce } from '../file-preview/hostedFrame';
import { useFrameSidebar, type FileSidebar } from '../library/useFileSidebar';
import { displayText as t } from '../localization/messages';
import { workbookDocument } from './document';
import { editorEvent, preferences } from './editorMessages';
import type { EditorCommand } from './protocol';
import { useEditorStartup } from './useEditorStartup';
import type { WorkbookEditorView } from './useWorkbookPreview';

function editorHtml(source?: string) {
  if (source) return workbookDocument(randomUUID().replaceAll('-', ''), { source });
  const asset = import.meta.env.WORKBOOK_EDITOR_ASSET ?? 'assets/workbooks/editor.js';
  const url = new URL(import.meta.env.BASE_URL + asset, document.baseURI).href;
  return workbookDocument(hostedFrameNonce(url) ?? randomUUID().replaceAll('-', ''), { url });
}

type Props = { view: WorkbookEditorView; mobile: boolean; sidebar?: FileSidebar; source?: string; fontScale?: number };

export function BrowserEditor({ view, mobile, sidebar, source, fontScale }: Props) {
  const { library, language } = view;
  const ref = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => editorHtml(source), [source]);
  const latest = useRef(view);
  latest.current = view;
  const globalSize = useGlobalFontSize();
  const scale = fontScale ?? globalSize / DEFAULT_FONT_SIZE;
  const update = useRef<() => void>();
  const { phase, ready, waitForReply } = useEditorStartup(library);
  const failed = phase === 'failed';
  useFrameSidebar(ref, sidebar, view.active && phase === 'ready');

  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const send = (command: EditorCommand) => frame.contentWindow?.postMessage(command, '*');
    let detach: (() => void) | undefined;
    const receive = (event: MessageEvent) => {
      if (!frame.isConnected || event.source !== frame.contentWindow || event.origin !== 'null') return;
      const data = editorEvent(event.data);
      if (!data) return;
      if (data.type !== 'ready') return latest.current.receive(data);
      detach?.();
      ready();
      update.current?.();
      detach = library.attach(send);
    };
    const hide = () => { if (document.hidden) void library.flush(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!library.session?.saving && !library.session?.editing) return;
      void library.flush();
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('message', receive);
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', hide);
    return () => {
      detach?.();
      window.removeEventListener('message', receive);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [library, ready, failed]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const dark = root.dataset.theme === 'dark' || root.dataset.themeMode === 'dark'
        || root.classList.contains('dark');
      ref.current?.contentWindow?.postMessage({ type: 'settings',
        settings: preferences(language, mobile, dark, scale) }, '*');
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-theme-mode'] });
    update.current = sync;
    sync();
    return () => observer.disconnect();
  }, [language, mobile, scale]);

  if (failed) return null;
  return <>
    {view.current && phase !== 'ready' &&
      <div role="status" className="notes-welcome">{t('client.workbooks.opening')}</div>}
    <iframe ref={ref} hidden={!view.current || phase !== 'ready'} title={t('client.workbooks.editor')}
      sandbox="allow-scripts" srcDoc={html} className="workbook-editor"
      onLoad={waitForReply} onError={waitForReply} />
  </>;
}
