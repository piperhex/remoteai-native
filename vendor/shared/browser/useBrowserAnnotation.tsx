import { useCallback, useContext, useEffect, useRef } from 'react';
import { message } from 'antd';
import type { Language } from '@remoteai/i18n';
import { ImageEditor } from '../chat/ImageEditor';
import { usePreviewImageAnnotation } from '../chat/usePreviewImageAnnotation';
import { BrowserClientContext } from '../file-preview/workspace/browserClient';
import type { BrowserTab } from '../provider-market/browserState';
import { displayText } from '../localization/uiText';
import { captureBrowserPage } from './captureBrowserPage';

export function useBrowserAnnotation(tab: BrowserTab | undefined, language: Language, referenced?: () => void) {
  const pages = useRef<HTMLDivElement>(null);
  const client = useContext(BrowserClientContext);
  const annotation = usePreviewImageAnnotation(async () => {
    const page = pages.current?.querySelector<HTMLElement>('.pm-browser-page.browser-tab-selected');
    if (!tab || !page || page.id !== `page-${tab.id}`) throw new Error('Page unavailable');
    return captureBrowserPage(page, tab, client);
  }, tab && JSON.stringify([tab.id, tab.url]));
  const translate = useCallback((key: string) => displayText(key, {}, language), [language]);
  const enabled = !!tab && annotation.available && !annotation.busy && !annotation.editing;
  useEffect(() => {
    if (annotation.failed) void message.error({ content: translate('client.remoteHostMessages.unableToCaptureTheScreenRightNow'),
      style: { maxWidth: 400, marginInline: 'auto' } });
  }, [annotation.failed, translate]);
  const editor = annotation.editing && <ImageEditor language={language} translate={translate} zIndex={2000}
    dataUrl={annotation.editing.source} mode={annotation.editing.mode} close={annotation.cancel}
    save={url => { annotation.save(url); referenced?.(); }} />;
  return { pages, editor, open: annotation.open, enabled };
}
