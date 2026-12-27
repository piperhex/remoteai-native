import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { BrowserClient, ManagedBrowserTab } from '../../browser/automation';
import { managedTabCommands, type UserCommand } from '../../browser/managed/tabCommands';
import type { BrowserTab } from '../../provider-market/browserState';

type Tabs = { tabs: BrowserTab[]; activeId: string };
export function useManagedTabCommands(current: RefObject<BrowserTab[]>, client: BrowserClient,
  update: (change: (state: Tabs) => Tabs) => void) {
  const sessions = useRef(new Map<string, ReturnType<typeof managedTabCommands>>()).current;
  const forget = useCallback((id: string) => { sessions.get(id)?.cancel(); sessions.delete(id); }, [sessions]);
  const clear = useCallback(() => { sessions.forEach(session => session.cancel()); sessions.clear(); }, [sessions]);
  useEffect(() => clear, [clear]);
  const feedback = useCallback((id: string, commandError?: BrowserTab['commandError']) => update(state => {
    if (!state.tabs.some(tab => tab.id === id && tab.commandError !== commandError)) return state;
    return { ...state, tabs: state.tabs.map(tab => tab.id === id ? { ...tab, commandError } : tab) };
  }), [update]);
  const run = useCallback((id: string, command: UserCommand) => {
    const tab = current.current?.find(entry => entry.id === id);
    if (!tab?.automationThread) return false;
    const replace = (oldId: string, opened: ManagedBrowserTab) => {
      sessions.delete(oldId);
      sessions.set(opened.id, session);
      update(state => {
        // The host may deliver browser/opened before the request reply.
        if (!state.tabs.some(entry => entry.id === oldId)) return state;
        const tabs = state.tabs.filter(entry => entry.id !== opened.id).map(entry => entry.id === oldId
          ? { ...entry, ...opened, commandError: undefined, history: [opened.url], historyIndex: 0 } : entry);
        return { ...state, tabs, activeId: state.activeId === oldId ? opened.id : state.activeId };
      });
    };
    const session = sessions.get(id) ?? managedTabCommands(tab.automationClient ?? client,
      { id, threadId: tab.automationThread, url: tab.url, destination: tab.destination }, { replace, feedback });
    sessions.set(id, session);
    session.update(tab.url);
    void session.run(command);
    return true;
  }, [client, current, feedback, sessions, update]);
  return { run, forget, clear, feedback };
}
