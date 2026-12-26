import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { remoteErrorText } from '../../localization/errors';
import type { ChatController } from '../../remote-chat/client/controller';
import type { ChatState, SendInput } from '../../remote-chat/client/types';
import { downloadedFileReferenceError } from '../DownloadedFileContext';
import type { AgentView } from './agentContext';

type Send = (input: SendInput) => Promise<boolean>;

/** Create the reference after the editor flushes, never on opening or merely typing into the panel. */
export async function sendDocumentTurn(view: AgentView, request: AbortSignal, options: {
  input: SendInput; mode: ChatState['mode']; send: Send;
}) {
  const { target, report } = view;
  const { input, mode, send } = options;
  if (!target.id || !view.active || request.aborted) return false;
  let reference: Awaited<ReturnType<typeof target.attach>> | undefined;
  let accepted = false;
  try {
    reference = await target.attach(target.id, request, mode);
    if (request.aborted) return false;
    // Edited queue entries may contain an earlier automatic copy. Always read this turn's document afresh.
    const other = input.attachments?.filter(item => !item.discovery) ?? [];
    accepted = await send({ ...input, attachments: reference.append(other) });
    return accepted;
  } catch (error) {
    if (!request.aborted) report(remoteErrorText(downloadedFileReferenceError(error,
      'client.discovery.referenceReadFailed')));
    return false;
  } finally {
    if (accepted) reference?.accepted();
    else reference?.remove();
  }
}

export function useAgentTurn(view: AgentView | undefined, controller: ChatController, state: ChatState) {
  const session = view?.session;
  const restoring = !!session?.threadId && !state.selected;
  const [reading, setReading] = useState(false);
  const inFlight = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => {
    if (!view?.active) return;
    return () => { inFlight.current?.abort(); };
  }, [session, view?.active]);
  useEffect(() => {
    if (restoring && session?.threadId && view?.active && state.ready) {
      // A failed recovery must not silently turn a follow-up into a second thread.
      void controller.openRecoveryThread(session.threadId);
    }
  }, [controller, session, restoring, state.ready, view?.active]);
  useLayoutEffect(() => {
    if (session && state.selected) session.threadId = state.selected.id;
  }, [session, state.selected?.id]);
  const send = async (input: SendInput) => {
    if (!view || inFlight.current || restoring || !state.ready) return false;
    const request = new AbortController();
    inFlight.current = request;
    setReading(true);
    try {
      return await sendDocumentTurn(view, request.signal, { input, mode: state.mode, send: next => {
        const latest = controller.snapshot();
        if (state.selected?.id !== latest.selected?.id || state.mode !== latest.mode) return Promise.resolve(false);
        return controller.send(next);
      } });
    } finally {
      inFlight.current = undefined;
      setReading(false);
    }
  };
  return { send, busy: restoring || reading };
}
