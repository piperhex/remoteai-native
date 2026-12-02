import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { isPhoto, prepareAgentFiles, type IncomingBatch } from './files';
import type { ConnectionMode } from '../../vendor/shared/remote-chat/protocol';

interface AgentShare {
  batch: IncomingBatch;
  complete: () => void;
  fail: (cause: unknown) => void;
}
export const AgentShareContext = createContext<AgentShare | undefined>(undefined);

export function useAgentShareReceiver(scope: string, mode: ConnectionMode | undefined,
  append: (prepared: Awaited<ReturnType<typeof prepareAgentFiles>>) => void, imagesOnly = false) {
  const request = useContext(AgentShareContext);
  const latest = useRef(append);
  useLayoutEffect(() => { latest.current = append; });
  useLayoutEffect(() => {
    if (!request || !mode || (imagesOnly && !request.batch.files.every(isPhoto))) return;
    let valid = true;
    void prepareAgentFiles(request.batch.files, mode).then(prepared => {
      if (!valid) return;
      latest.current(prepared);
      request.complete();
    }).catch(error => { if (valid) request.fail(error); });
    return () => { valid = false; };
  }, [scope, mode, request, imagesOnly]);
}
