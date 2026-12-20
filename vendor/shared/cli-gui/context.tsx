import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { CliController } from './controller';
import { phoneTransport } from './phoneTransport';
import type { CliState } from './controller';
import type { ChatComputer } from '../remote-chat/devices';
import type { CliTransport } from './types';

const CliContext = createContext<{ controller: CliController; state: CliState } | null>(null);
export const useCliGui = () => useContext(CliContext);

export function CliGuiProvider({ transport, children, enabled = true, createMessageId, phone }: {
  transport: CliTransport; children: ReactNode; enabled?: boolean; createMessageId?: () => string;
  phone?: ChatComputer;
}) {
  const latest = useRef(phone);
  latest.current = phone;
  const controller = useMemo(() => {
    const scoped = phone ? phoneTransport(transport, phone.deviceId, () => latest.current) : transport;
    return new CliController(scoped, createMessageId);
  }, [transport, createMessageId, phone?.deviceId]);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => enabled ? controller.start() : undefined, [controller, enabled]);
  return <CliContext.Provider value={{ controller, state }}>{children}</CliContext.Provider>;
}
