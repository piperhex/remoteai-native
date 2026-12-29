import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { fromByteArray } from 'base64-js';
import type { AttachmentReference } from '../conversation/attachmentTypes';
import { DISCOVERY_EVENT, DiscoverySources, documentBytes, isDocumentModule, type DiscoveryTransport,
  type DocumentModule, type DocumentSource } from '../conversation/discoveryDocument';
import { portableFilename } from '../downloads/portableFilename';
import type { LoungeSource } from '../lounge/agentReference';
import { remoteErrorText } from '../localization/errors';
import { displayText as t } from '../localization/messages';
import { checkFileUploadSize } from '../remote-chat/policy';
import type { ConnectionMode } from '../remote-chat/protocol';
import {
  appendDownloadedFile, DownloadedFileProvider, downloadedFileReferenceError, useReferenceDownloadedFile,
} from './DownloadedFileContext';
import { DiscoveryAgentProvider } from './discovery/agentContext';
import { useCommittedCallback } from './useCommittedCallback';

type Page = DocumentModule | 'ssh' | 'lounge';
interface Destination {
  children: ReactNode;
  owner: string;
  newId?: () => string;
  page: string;
  openChat(): void;
  report(message: string): void;
}
interface DocumentCopy { name: string; bytes: string | Uint8Array; source?: DocumentSource }
type Source = AttachmentReference | DocumentCopy | { name: string; bytes: string; lounge: LoungeSource } | undefined;
type Read = (signal: AbortSignal) => Source | Promise<Source>;
const Context = createContext<{ page: Page; busy: boolean; run(read: Read): void } | undefined>(undefined);
const Sources = createContext<DiscoverySources | undefined>(undefined);
export const useDiscoverySources = () => useContext(Sources);
const labels = { notes: 'client.notes.title', boards: 'client.boards.title', workbooks: 'client.workbooks.title',
  'mind-map': 'client.mindMap.title', presentations: 'client.presentations.title',
  lounge: 'client.lounge.title' } as const;

export function isReferencePage(page: string): page is Page {
  return page === 'ssh' || page === 'lounge' || isDocumentModule(page);
}

export function useCanReference(page: Page) {
  return useContext(Context)?.page === page;
}

/** Discovery and Downloads both target the selected composer's account-scoped attachment receiver. */
export function DiscoveryReferenceProvider(props: Destination) {
  const sources = useMemo(() => new DiscoverySources(props.newId), [props.owner, props.newId]);
  useLayoutEffect(() => () => sources.clear(), [sources]);
  return <Sources.Provider value={sources}><DownloadedFileProvider owner={props.owner}>
    <DiscoveryActions {...props} />
  </DownloadedFileProvider></Sources.Provider>;
}

/** Retained chat connections may receive a request even when another page is visible. */
export function useDiscoveryRequests(transport?: DiscoveryTransport) {
  const sources = useContext(Sources);
  useLayoutEffect(() => {
    if (!sources || !transport) return;
    let closed = false;
    let unsubscribe: (() => void) | undefined;
    const subscription = transport.subscribe(event => {
      if (closed || event.method !== DISCOVERY_EVENT) return;
      // An interrupted transport expires on the host. Never replay a possible write.
      void sources.receive(transport, event.params).catch(() => undefined);
    });
    void Promise.resolve(subscription).then(stop => {
      if (closed) stop();
      else unsubscribe = stop;
    }).catch(() => undefined);
    return () => { closed = true; unsubscribe?.(); };
  }, [sources, transport]);
}

function attachment(source: Source, mode: ConnectionMode, page: string, sources: DiscoverySources): AttachmentReference {
  if (!source || !isReferencePage(page)) throw new Error();
  if ('kind' in source) return source;
  if (page === 'ssh') throw new Error();
  const bytes = documentBytes(source.bytes);
  checkFileUploadSize(bytes.length, mode);
  const name = portableFilename(`[${t(labels[page])}] ${portableFilename(source.name)}`);
  const data = fromByteArray(bytes);
  if ('lounge' in source && page === 'lounge') {
    return { kind: 'file', name, path: '', data, discovery: sources.bindLounge(source.lounge) };
  }
  if ('lounge' in source || page === 'lounge' || (!source.source && page !== 'workbooks')) throw new Error();
  return { kind: 'file', name, path: '', data,
    discovery: source.source ? sources.bind(page, source.source, mode) : { module: page } };
}

function DiscoveryActions({ children, page, owner, openChat, report }: Destination) {
  const add = useReferenceDownloadedFile();
  const sources = useContext(Sources)!;
  const callbacks = useRef({ openChat, report });
  useLayoutEffect(() => { callbacks.current = { openChat, report }; }, [openChat, report]);
  const pending = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    setBusy(false);
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [page, owner]);

  const run = useCallback(async (read: Read) => {
    if (pending.current) return;
    const request = new AbortController();
    let binding: string | undefined;
    pending.current = request;
    setBusy(true);
    try {
      await add(async mode => {
        const source = await read(request.signal);
        if (request.signal.aborted) throw new Error();
        const file = attachment(source, mode, page, sources);
        binding = file.discovery?.binding;
        return file;
      }, request.signal);
      sources.accepted();
      if (!request.signal.aborted) callbacks.current.openChat();
    } catch (cause) {
      if (binding) sources.remove(binding);
      if (request.signal.aborted) return;
      const fallback = page === 'lounge'
        ? 'client.lounge.agentReferenceUnavailable' : 'client.discovery.referenceReadFailed';
      const message = downloadedFileReferenceError(cause, fallback);
      callbacks.current.report(remoteErrorText(message));
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setBusy(false);
      }
    }
  }, [add, page, sources]);
  const value = useMemo(() => isReferencePage(page) ? { page, busy, run } : undefined, [page, busy, run]);
  return <Context.Provider value={value}>
    <DiscoveryAgentProvider page={page} owner={owner} report={report}>{children}</DiscoveryAgentProvider>
  </Context.Provider>;
}

export function useDiscoveryReference<T>(page: Page, read: (item: T, signal: AbortSignal) => ReturnType<Read>) {
  const destination = useContext(Context);
  const sources = useContext(Sources);
  const attach = useCommittedCallback(async (item: T, signal: AbortSignal, mode: ConnectionMode) => {
    if (!sources || destination?.page !== page || signal.aborted) throw new Error();
    const source = await read(item, signal);
    if (signal.aborted) throw new Error();
    const file = attachment(source, mode, page, sources);
    const binding = file.discovery?.binding;
    return {
      append: (existing: AttachmentReference[]) => appendDownloadedFile(existing, file, mode),
      accepted: () => sources.accepted(),
      remove: () => { if (binding) sources.remove(binding); },
    };
  });
  const busy = destination?.page === page && destination.busy;
  const actions = (item: T) => destination?.page === page ? [{
    key: 'reference' as const, label: t('client.discovery.referenceInAgentHub'), disabled: busy,
    run: () => destination.run(signal => read(item, signal)),
  }] : [];
  return { actions, busy, attach };
}
