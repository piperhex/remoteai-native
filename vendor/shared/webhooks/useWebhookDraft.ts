import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { useDiscoverySources } from '../chat/DiscoveryReferences';
import { projectIdentity } from '../chat/projectPaths';
import { useCommittedCallback } from '../chat/useCommittedCallback';
import type { AttachmentReference } from '../conversation/attachmentTypes';
import { WebhookError, type WebhookClient } from './protocol';
import {
  webhookSnapshot, webhookSource, type PrepareDraft, type OpenInboxThread, type WebhookDraft,
} from './reference';

export const WebhookDraftContext = createContext<WebhookDraft | undefined>(undefined);

/** Resolve full bodies in the signed-in host. Only IDs and choices cross the native WebView bridge. */
export function useWebhookComposer(client: WebhookClient | undefined, open: OpenInboxThread,
  active = true): PrepareDraft {
  const sources = useDiscoverySources();
  const pending = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => () => {
    pending.current?.abort();
    pending.current = undefined;
  }, [client, sources, active]);
  return useCommittedCallback(async (request: Parameters<PrepareDraft>[0], progress?: () => void) => {
    if (!client || !sources || !active || pending.current) throw new WebhookError('client.webhooks.draftFailed');
    const read = new AbortController();
    pending.current = read;
    try {
      // Recheck mutable state even when every selected body is already in the account cache.
      const { messages } = await client.snapshot();
      const current = new Map(messages.map(item => [item.id, item.handled]));
      if (request.entries.some(item => current.get(item.id) !== item.handled)) {
        throw new WebhookError('client.webhooks.batchChanged');
      }
      const { name, data, ids } = await webhookSnapshot(client, request, read.signal, progress);
      if (read.signal.aborted) throw new WebhookError('client.webhooks.draftFailed');
      const discovery = sources.bindWebhooks(webhookSource(client, ids));
      sources.accepted();
      let file: AttachmentReference | undefined = { kind: 'file', path: '', name, data, discovery };
      open(request.deviceId, request.threadId ?? '', {
        cwd: request.cwd, threadId: request.threadId, binding: discovery.binding,
        take: owner => {
          if (!file || owner !== sources) return;
          const result = file;
          file = undefined;
          return result;
        },
      });
    } catch (error) {
      if (error instanceof WebhookError) throw error;
      throw new WebhookError('client.webhooks.draftFailed');
    } finally {
      if (pending.current === read) pending.current = undefined;
    }
  });
}

interface Receiver {
  active: boolean;
  threadId: string | null;
  cwd: string;
  add(file: AttachmentReference): boolean | void;
  focus(): void;
  failed(): void;
}

/** Wait for the requested workspace and draft. Retained tabs and re-mounts must never replay the handoff. */
export function useReceiveWebhookDraft(receiver: Receiver) {
  const draft = useContext(WebhookDraftContext);
  const sources = useDiscoverySources();
  useEffect(() => {
    if (!draft || !sources || !receiver.active || draft.threadId !== (receiver.threadId ?? undefined)) return;
    if (!draft.threadId && projectIdentity(draft.cwd) !== projectIdentity(receiver.cwd)) return;
    const file = draft.take(sources);
    if (!file) return;
    try {
      if (receiver.add(file) !== false) {
        receiver.focus();
        return;
      }
    } catch { /* Preserve the current draft when the upload policy or attachment limit rejects the selection. */ }
    sources.remove(draft.binding);
    receiver.failed();
  }, [draft, sources, receiver]);
}
