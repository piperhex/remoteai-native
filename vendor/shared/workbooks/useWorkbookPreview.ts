import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { isPackage, maxWorkbookBytes } from './model';
import type { EditorCommand, EditorEvent } from './protocol';
import type { RecentWorkbooks, WorkbookPreview } from './recent';
import type { WorkbookView } from './useWorkbooks';

export const RecentWorkbooksContext = createContext<RecentWorkbooks | undefined>(undefined);

export type WorkbookEditorView = Pick<WorkbookView, 'language' | 'receive' | 'active'> & {
  current?: { name: string };
  library: {
    current?: { name: string };
    session?: { saving: boolean; editing: boolean };
    attach(send: (command: EditorCommand) => void): () => void;
    flush(): Promise<boolean>;
    editorFailed(): void;
    editorUnavailable(): void;
  };
};

let sequence = 0;

/** A preview has no store, writable session or connection to the editor open in Discover. */
export function useWorkbookPreview({ name, bytes, path, source }: WorkbookPreview) {
  const account = useContext(RecentWorkbooksContext);
  // A retained tab belongs to the account that opened it. Signing in must not replay its history.
  const [recents] = useState(account);
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  const [failure, setFailure] = useState<string>();
  const preview = useMemo(() => {
    const key = 'preview-' + ++sequence;
    let finished = false;
    const fail = () => { finished = true; setFailure(key); };
    const library = {
      current: { name },
      attach(send: (command: EditorCommand) => void) {
        send({ type: 'open', key, name, bytes, preview: 'embedded' });
        return () => {};
      },
      flush: async () => true,
      editorFailed: fail,
      editorUnavailable: fail,
    };
    const receive = (message: Exclude<EditorEvent, { type: 'ready' }>) => {
      if (message.key !== key || finished) return;
      if (message.type === 'failed') return fail();
      if (message.type !== 'opened') return;
      finished = true;
      void recents?.remember({ name, bytes, path, source }, message.sheet);
    };
    return { key, library, receive, timeout() { if (!finished) fail(); } };
  }, [name, bytes, path, source, recents]);

  useEffect(() => {
    const timer = setTimeout(preview.timeout, 60_000);
    return () => clearTimeout(timer);
  }, [preview]);
  const view: WorkbookEditorView = { ...preview, language, active: true, current: preview.library.current };
  const failed = failure === preview.key || !isPackage(bytes) || bytes.length > maxWorkbookBytes;
  return { view, key: preview.key, failed };
}
