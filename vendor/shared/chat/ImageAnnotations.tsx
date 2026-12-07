import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ConnectionMode } from '../remote-chat/protocol';

import type { BrowserQuoteTarget } from '../browser/references/session';

interface AnnotationTarget {
  browser?: BrowserQuoteTarget;
  scope: string;
  add: (url: string) => void;
  focus: () => void;
  mode?: ConnectionMode;
}

function annotationStore() {
  const listeners = new Set<() => void>();
  let current: (AnnotationTarget & { owner: object }) | null = null;
  return {
    get current() { return current; },
    available: () => current !== null,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    register(target: NonNullable<typeof current>) {
      current = target;
      listeners.forEach(listener => listener());
      return () => {
        if (current !== target) return;
        current = null;
        listeners.forEach(listener => listener());
      };
    },
  };
}

const Context = createContext<ReturnType<typeof annotationStore> | null>(null);

/** A retained workspace shares its composer with the application browser only while selected. */
export function ImageAnnotationsProvider({ children, shareWithParent }: { children: ReactNode; shareWithParent?: boolean }) {
  const parent = useContext(Context);
  const [local] = useState(annotationStore);
  return <Context.Provider value={shareWithParent && parent ? parent : local}>{children}</Context.Provider>;
}

export const useImageAnnotationTarget = () => useContext(Context);

export function useComposerImageAnnotations(options: AnnotationTarget & { enabled: boolean }) {
  const target = useImageAnnotationTarget();
  const latest = useRef(options);
  useLayoutEffect(() => { latest.current = options; });
  useLayoutEffect(() => {
    if (!target || !options.enabled) return;
    return target.register({ owner: latest, scope: options.scope, mode: options.mode,
      browser: options.browser && { ...options.browser, add: quote => latest.current.browser?.add(quote) ?? false },
      add: url => latest.current.add(url), focus: () => latest.current.focus() });
  }, [target, options.scope, options.enabled, options.mode, options.browser?.client, options.browser?.threadId, !!options.browser]);
}
