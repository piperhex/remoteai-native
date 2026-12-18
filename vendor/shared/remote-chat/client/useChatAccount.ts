import { useContext } from 'react';
import { ChatUsageContext } from '../ChatUsageContext';
import { concurrentAccountFilter, guiAccountSelectionForEngine, isGuiAccountSelected,
  type GuiAccountsSnapshot } from '../guiAccounts';
import type { GuiEngine } from '../../cli-gui/types';

export function useChatAccount(snapshot: GuiAccountsSnapshot | null, fallback: string, engine: GuiEngine = 'codex') {
  const status = useContext(ChatUsageContext);
  const concurrent = engine === 'codex' ? status.concurrent : undefined;
  // A slow first response must not briefly expose the global account as a selectable choice.
  const pending = engine === 'codex' && !!status.refresh && !status.usage && !status.error;
  const all = snapshot?.choices ?? [];
  const selection = concurrent?.selection ?? guiAccountSelectionForEngine(snapshot?.selection, all, engine);
  const current = pending ? undefined : all.find(choice => isGuiAccountSelected(choice, selection));
  const pool = concurrent ? all.filter(choice => choice.available).filter(concurrentAccountFilter(concurrent)) : all;
  return {
    current, concurrent, pending, choices: pending && !concurrent ? [] : pool,
    initials: Array.from(current?.name.trim() || '').slice(0, 2).join('') || fallback,
    refreshUsage: status.refresh,
  };
}
