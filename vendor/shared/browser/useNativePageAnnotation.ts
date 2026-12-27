import type { BrowserReferenceActions } from './references/menuSelection';
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { useImageAnnotationTarget } from '../chat/ImageAnnotations';
import type { BrowserTab } from '../provider-market/browserState';
import type { BrowserClient } from './automation';
import { registerPageAnnotation } from './nativePageAnnotation';

const noSubscription = () => () => {};

export function useNativePageAnnotation(options: {
  tab?: BrowserTab; client: BrowserClient; label: string; enabled: boolean; capture: () => void;
  close: () => void; referenceLabel: string; selectionLabel: string; reference?: BrowserReferenceActions;
  searchLabel: string; search: (text: string) => void;
}) {
  const target = useImageAnnotationTarget();
  const receiver = useSyncExternalStore(target?.subscribe ?? noSubscription, () => target?.current);
  const { tab, label, enabled } = options;
  const native = isTauri() && navigator.userAgent.includes('Windows')
    && (!tab?.automationThread || (tab.automationClient ?? options.client).native);
  const kind = tab?.automationThread ? 'conversation' : 'provider';
  const actions = useRef(options);
  const canReference = !!options.reference;
  useLayoutEffect(() => { actions.current = options; });
  useLayoutEffect(() => {
    if (!native || !tab) return;
    return registerPageAnnotation({ id: tab.id, kind, label, enabled, referenceLabel: options.referenceLabel,
      searchLabel: options.searchLabel.split('\0'),
      canReference, selectionLabel: options.selectionLabel }, (action, text) => {
      if (action === 'close') { actions.current.close(); return; }
      if (action === 'search') { if (text) actions.current.search(text); return; }
      if (target?.current !== receiver) return;
      if (action === 'selection') { if (text) actions.current.reference?.quoteSelection(text); return; }
      if (action === 'reference') actions.current.reference?.page(); else actions.current.capture();
    });
  }, [native, tab?.id, tab?.url, kind, label, enabled, canReference, options.referenceLabel,
    options.selectionLabel, options.searchLabel, receiver, target]);
}
