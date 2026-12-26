import { useContext, useEffect, useMemo, useSyncExternalStore, type ContextType } from 'react';
import { Alert } from 'react-native';
import type { FileReference } from '../../vendor/shared/chat/fileReference';
import { fileResourceUrl } from '../../vendor/shared/file-preview/resourceAddress';
import { previewReference } from '../../vendor/shared/file-preview/workspace/references';
import { NativeBrowserContext } from '../browser/context';
import type { NativeBrowserResource } from '../browser/browserTabs';
import { t } from '../i18n';
import { ChatImageContext } from './ChatImage';
import { ChatImagePreviewProvider } from './ChatImagePreview';
import { ChatFileContext, FilePreviewContent, type ChatFileOptions } from './ChatFilePreview';

type Snapshot = { options: ChatFileOptions; images: ContextType<typeof ChatImageContext> };
function createSession(initial: Snapshot) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update: (value: Snapshot) => { snapshot = value; listeners.forEach(listener => listener()); },
  };
}
type Session = ReturnType<typeof createSession>;

function BrowserFilePreview({ session, file, active, close, open, onDirtyChange }: {
  session: Session; file: FileReference; active: boolean; close: () => void; open: (file: FileReference) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { options, images } = useSyncExternalStore(session.subscribe, session.snapshot);
  return <ChatImageContext.Provider value={images}>
    <ChatFileContext.Provider value={next => {
      const resolved = previewReference(next.path, file.path);
      open(resolved ? { ...next, path: resolved.path } : next);
    }}>
      <ChatImagePreviewProvider active={active}>
        <FilePreviewContent {...options} file={file} embedded active={active} close={close}
          onDirtyChange={onDirtyChange} />
      </ChatImagePreviewProvider>
    </ChatFileContext.Provider>
  </ChatImageContext.Provider>;
}

/** Keep each tab attached to its original conversation while connection readiness remains live. */
export function useBrowserFilePreview(options: ChatFileOptions) {
  const browser = useContext(NativeBrowserContext);
  const images = useContext(ChatImageContext);
  const session = useMemo(() => createSession({ options, images }), [options.threadId, options.files]);
  useEffect(() => { session.update({ options, images }); }, [session, options, images]);
  useEffect(() => () => {
    const current = session.snapshot();
    session.update({ options: { ...current.options, ready: false },
      images: current.images ? { ...current.images, ready: false } : null });
  }, [session]);
  const open = (file: FileReference) => {
    const onDirtyChange = (dirty: boolean) => {
      if (!dirty) { delete resource.beforeDiscard; return; }
      resource.beforeDiscard = proceed => Alert.alert(resource.title, t('client.presentations.discardHint'), [
        { text: t('client.projectExplorer.cancel'), style: 'cancel' },
        { text: t('client.presentations.discardAction'), style: 'destructive', onPress: proceed },
      ]);
    };
    const resource: NativeBrowserResource = {
      title: file.path.split(/[\\/]/).at(-1) ?? file.path, url: fileResourceUrl(file.path),
      render: props => <BrowserFilePreview {...props} session={session} file={file} open={open}
        onDirtyChange={onDirtyChange} />,
    };
    browser?.openResource(resource);
  };
  return browser?.openResource ? open : null;
}
