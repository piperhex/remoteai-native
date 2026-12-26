import { useEffect } from 'react';
import { canSave, type DocumentTab, type ProjectDocuments } from './documents';

export function useAutoSave(options: {
  tabs: DocumentTab[]; store: ProjectDocuments; delay: number; enabled: boolean;
}) {
  const { tabs, store, delay, enabled } = options;
  useEffect(() => {
    if (!enabled || !delay) return;
    // A presentation round trip can alter unsupported markup. Only an explicit save replaces the source.
    const timers = tabs.filter(tab => !tab.presentation && canSave(tab) && !tab.error && !tab.workbook?.editing
      && !tab.workbook?.pending).map(tab =>
      setTimeout(() => { void store.save(tab.path); }, Math.max(0, tab.editedAt + delay - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [tabs, store, delay, enabled]);
}
