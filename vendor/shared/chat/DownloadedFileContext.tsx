import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { attachmentKey, type AttachmentReference } from '../conversation/attachmentTypes';
import { portableFilename } from '../downloads/portableFilename';
import { remoteAttachments } from '../remote-chat/composerAttachments';
import { UploadPolicyError } from '../remote-chat/policy';
import type { ConnectionMode } from '../remote-chat/protocol';

type AddFile = (file: AttachmentReference, mode: ConnectionMode) => void | boolean;
interface Receiver { mode: ConnectionMode; add: AddFile }
const Context = createContext<{ current: Receiver | null } | null>(null);
const unavailable = 'client.projectBrowser.unableToAddTheReferenceCheckThatChatIsAvailable';

export function downloadedFileReferenceError(cause: unknown,
  fallback = 'client.chat.couldNotAddTheFilePleaseChooseItAgain') {
  if (cause instanceof UploadPolicyError) return cause.message;
  return cause instanceof Error && cause.message === unavailable ? unavailable : fallback;
}

/** The draft keys uploads by name. Preserve an existing file when a different document has the same title. */
export function draftUpload(existing: readonly AttachmentReference[], file: AttachmentReference) {
  if (file.data === undefined) return file;
  const base = portableFilename(file.name);
  const uploads = new Map(existing.filter(item => item.data !== undefined).map(item => [item.name, item]));
  let name = base;
  for (let n = 2; n <= uploads.size + 1 && uploads.has(name); n++) {
    const entry = uploads.get(name)!;
    if (entry.data === file.data && entry.discovery?.module === file.discovery?.module
      && entry.discovery?.id === file.discovery?.id) break;
    name = portableFilename(`(${n}) ${base}`);
  }
  return name === file.name ? file : { ...file, name };
}

export function appendDownloadedFile(existing: AttachmentReference[], source: AttachmentReference,
  mode: ConnectionMode) {
  const file = draftUpload(existing, source);
  const index = existing.findIndex(entry => {
    if (file.discovery?.module === 'lounge') return attachmentKey(entry) === attachmentKey(file);
    return file.path ? entry.path === file.path : entry.name === file.name && entry.data === file.data;
  });
  const next = [...existing];
  next[index < 0 ? next.length : index] = file;
  remoteAttachments(next, mode);
  return next;
}

export function DownloadedFileProvider({ children, owner }: { children: ReactNode; owner: string }) {
  const target = useMemo(() => ({ current: null as Receiver | null }), [owner]);
  return <Context.Provider value={target}>{children}</Context.Provider>;
}

export function useDownloadedFileReceiver({ mode, scope, add }: {
  mode?: ConnectionMode; scope: string; add: AddFile;
}) {
  const target = useContext(Context);
  const latest = useRef(add);
  useLayoutEffect(() => { latest.current = add; }, [add]);
  useLayoutEffect(() => {
    if (!target || !mode) return;
    const receiver: Receiver = { mode, add: (file, mode) => latest.current(file, mode) };
    target.current = receiver;
    return () => { if (target.current === receiver) target.current = null; };
  }, [target, mode, scope]);
}

export function useReferenceDownloadedFile() {
  const target = useContext(Context);
  return useCallback(async (load: (mode: ConnectionMode) => Promise<AttachmentReference>, signal?: AbortSignal) => {
    const receiver = target?.current;
    if (!receiver) throw new Error(unavailable);
    const file = await load(receiver.mode);
    if (signal?.aborted || target.current !== receiver) throw new Error(unavailable);
    if (receiver.add(file, receiver.mode) === false) throw new Error(unavailable);
  }, [target]);
}
