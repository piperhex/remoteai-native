import type { BrowserAction } from '../../provider-market/browserState';
import type { BrowserClient, BrowserCommand, ManagedBrowserTab } from '../automation';
import { randomUUID } from '../../crypto/randomUUID';

export type UserCommand = Extract<BrowserCommand, { action: 'navigate' }> | { action: BrowserAction };
type Target = Pick<ManagedBrowserTab, 'id' | 'threadId' | 'url' | 'destination'>;
const errorKeys = ['market.browserTabUnavailable', 'market.browserInvalidUrl', 'market.browserLimit'] as const;
export function browserCommandError(error: unknown) {
  const code = error instanceof Error ? error.message : error;
  return errorKeys.find(key => key === code) ?? 'market.browserFailed';
}

/** Only an explicit visit or reload may reopen an expired preview on its original computer. */
export function managedTabCommands(owner: BrowserClient, initial: Target, callbacks: {
  replace: (oldId: string, tab: ManagedBrowserTab) => void;
  feedback: (id: string, error?: ReturnType<typeof browserCommandError>) => void;
}) {
  let target = initial;
  let observedUrl = initial.url;
  let cancelled = false;
  let pending = Promise.resolve();
  let retry: { url: string; requestId: string } | undefined;
  const execute = async (command: UserCommand) => {
    if (cancelled) return;
    const { id, threadId, destination } = target;
    try {
      await owner.request({ threadId, tabId: id, command });
      if (command.action === 'navigate') target = { ...target, url: command.url };
    } catch (error) {
      if (cancelled) return;
      if (browserCommandError(error) !== 'market.browserTabUnavailable'
        || (command.action !== 'reload' && command.action !== 'navigate')) throw error;
      const url = command.action === 'navigate' ? command.url : target.url;
      retry ??= { url, requestId: randomUUID() };
      const opening = retry;
      const { tab } = await owner.request({ threadId, command: { action: 'open', destination, ...opening } })
        .catch(error => {
          if (browserCommandError(error) !== 'market.browserFailed') retry = undefined;
          throw error;
        });
      if (!tab || tab.threadId !== threadId) throw error;
      if (cancelled) {
        await owner.request({ threadId, tabId: tab.id, command: { action: 'close' } });
        return;
      }
      target = tab;
      observedUrl = tab.url;
      retry = undefined;
      callbacks.replace(id, tab);
      if (url !== opening.url) {
        await owner.request({ threadId, tabId: tab.id, command: { action: 'navigate', url } });
        target = { ...target, url };
      }
    }
    if (!cancelled) callbacks.feedback(target.id);
  };
  return {
    run(command: UserCommand) {
      pending = pending.then(() => execute(command)).catch(error => {
        if (!cancelled) callbacks.feedback(target.id, browserCommandError(error));
      });
      return pending;
    },
    update(url: string) {
      // A remote screenshot can lag behind an accepted address-bar visit.
      if (url !== observedUrl) { observedUrl = url; target = { ...target, url }; }
    },
    cancel() { cancelled = true; },
  };
}
