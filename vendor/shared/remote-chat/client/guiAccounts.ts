import { GUI_ACCOUNTS_EVENT, type GuiAccountsClient } from '../guiAccounts';
import type { AntigravityTransport } from '../../accounts/antigravityAccounts';
import type { ClaudeAccountTransport } from '../../accounts/claudeAccounts';
import type { FingerprintTransport } from '../../accounts/fingerprint/protocol';
import type { WatchGuiTool } from '../toolUpdates';
import type { GuiEvent } from './types';

export function createAccountTransports(send: <T>(body: unknown) => Promise<T>, watch?: WatchGuiTool) {
  const antigravityAccounts: AntigravityTransport = {
    request: request => send({ operation: 'antigravityAccounts', request }),
  };
  const claudeAccounts: ClaudeAccountTransport = {
    watch,
    request: request => send({ operation: 'claudeAccounts', request }),
  };
  const modelFingerprint: FingerprintTransport = {
    request: request => send({ operation: 'modelFingerprint', request }),
  };
  return { antigravityAccounts, claudeAccounts, modelFingerprint };
}

export function createGuiAccountsClient(options: {
  request: <T>(body: unknown) => Promise<T>;
  subscribe: (listener: (event: GuiEvent) => void) => () => void;
}): GuiAccountsClient {
  return {
    antigravity: createAccountTransports(options.request).antigravityAccounts,
    read: () => options.request({ operation: 'guiAccountsRead' }),
    select: (selection) => options.request({ operation: 'guiAccountSelect', selection }),
    subscribe: (changed) => options.subscribe((event) => {
      if (event.method === GUI_ACCOUNTS_EVENT || event.method === 'claudeAccounts/changed') changed();
    }),
  };
}
