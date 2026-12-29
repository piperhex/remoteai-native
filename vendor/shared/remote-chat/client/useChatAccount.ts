import { useContext } from 'react';
import { ChatUsageContext } from '../ChatUsageContext';
import { concurrentAccountFilter, guiAccountSelectionForEngine, isAntigravityChoice, isGuiAccountSelected,
  type GuiAccountChoice, type GuiAccountSelection, type GuiAccountsSnapshot } from '../guiAccounts';
import type { GuiEngine } from '../../cli-gui/types';

/** A confirmed manual route takes precedence over a delayed concurrent usage update. */
export function usePickerUsage(selection?: GuiAccountSelection) {
  const status = useContext(ChatUsageContext);
  return status.concurrent && isAntigravityChoice(selection)
    ? { ...status, concurrent: undefined } : status;
}

export function useChatAccount(snapshot: GuiAccountsSnapshot | null, fallback: string, engine: GuiEngine = 'codex') {
  const status = usePickerUsage(snapshot?.selection);
  const concurrent = engine === 'codex' ? status.concurrent : undefined;
  // A slow first response must not briefly expose the global account as a selectable choice.
  const pending = engine === 'codex' && !isAntigravityChoice(snapshot?.selection)
    && !!status.refresh && !status.usage && !status.error;
  const all = snapshot?.choices ?? [];
  const selection = concurrent?.selection ?? guiAccountSelectionForEngine(snapshot?.selection, all, engine);
  const current = pending ? undefined : all.find(choice => isGuiAccountSelected(choice, selection));
  const pool = concurrent ? all.filter(choice => choice.available).filter(concurrentAccountFilter(concurrent)) : all;
  const isSelected = (choice: GuiAccountChoice) => concurrent ? !isAntigravityChoice(choice) : choice === current;
  return {
    current, concurrent, pending, isSelected, choices: pending && !concurrent ? all.filter(isAntigravityChoice) : pool,
    initials: Array.from(current?.name.trim() || '').slice(0, 2).join('') || fallback,
    refreshUsage: status.refresh,
  };
}
