import { createContext, useContext } from 'react';
import type { ConcurrentUsage, UsageSummary } from './usage';

/** The account, avatar and quota card must all describe the same host response. */
export const ChatUsageContext = createContext<{
  usage: UsageSummary | null; visible: boolean; concurrent?: ConcurrentUsage;
  error?: string; refresh?: () => void;
}>({ usage: null, visible: true });

/** Settings can also run on their own, outside a connected chat. */
export function useConnectedUsage() {
  const status = useContext(ChatUsageContext);
  return status.refresh ? status : null;
}
