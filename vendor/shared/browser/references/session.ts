import type { BrowserClient, BrowserCommand, ReferenceMessage } from '../automation';
import type { ReplyQuote } from '../../conversation/replyQuotes';

export type PageCommand = Exclude<BrowserCommand, { action: 'reference' | 'extensions' | 'open' }>
  & { action: 'snapshot' | 'screenshot' | 'navigate' | 'back' | 'forward' | 'reload' | 'stop'
    | 'click' | 'type' | 'select' | 'scroll' | 'key' };
function pageCommand(command?: BrowserCommand): command is PageCommand {
  if (!command) return false;
  switch (command.action) {
    case 'navigate': {
      try {
        const url = new URL(command.url);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
      } catch { return false; }
    }
    case 'snapshot': case 'screenshot': case 'back': case 'forward': case 'reload': case 'stop':
    case 'click': case 'type': case 'select': case 'scroll': case 'key': return true;
    default: return false;
  }
}

export interface BrowserQuoteTarget {
  client: BrowserClient; threadId: string | null;
  add: (quote: ReplyQuote) => boolean;
}
export interface LivePage {
  run: (command: PageCommand) => Promise<unknown>;
  dispose: (callback: () => void) => () => void;
}

export async function quoteBrowserPage(options: {
  receiver: BrowserQuoteTarget; current: () => boolean; title: string; url: string;
  page?: LivePage; uuid: () => string;
}) {
  const { receiver, title, url, page, current, uuid } = options;
  const id = uuid();
  const text = title && title !== url ? title + '\n' + url : url;
  const quote: ReplyQuote = { messageId: id, text, source: 'browser' };
  if (!page) return current() && receiver.add(quote);
  const key = uuid();
  const { client, threadId } = receiver;
  const send = (request: ReferenceMessage) => client.request({ threadId: threadId ?? 'draft', tabId: id,
    command: { action: 'reference', request } });
  let disposed = false;
  const stop = await client.subscribe(event => {
    if (disposed || event.type !== 'referenceAction' || event.tabId !== id) return;
    const { operation } = event;
    void (async () => {
      const { command } = await send({ type: 'take', key, operation });
      if (disposed) return;
      if (!pageCommand(command)) {
        await send({ type: 'reply', key, operation, error: 'market.browserInvalidUrl' }); return;
      }
      let result: unknown;
      let error: string | undefined;
      try { result = await page.run(command); }
      catch (reason) { error = reason instanceof Error ? reason.message : String(reason); }
      await send({ type: 'reply', key, operation, result, error });
    })().catch(reason => console.debug('Browser reference operation expired', reason));
  });
  const release = () => {
    disposed = true; stop();
    void send({ type: 'release', key }).catch(reason => console.debug('Browser reference released', reason));
  };
  const detach = page.dispose(release);
  try {
    if (!disposed && current()) {
      await send({ type: 'register', key, draft: !threadId });
      if (!disposed && current() && receiver.add({ ...quote, browserTabId: id })) return true;
    }
  } catch (error) { detach(); release(); throw error; }
  detach(); release(); return false;
}
