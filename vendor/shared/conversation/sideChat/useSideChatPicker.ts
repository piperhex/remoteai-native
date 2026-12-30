import { useEffect, useState } from 'react';
import type { ComposerSettings } from '../../remote-chat/composer';
import { composerSettingsFields, type SettingField } from '../../remote-chat/settingsMenu';
import { resolveModelSelection } from '../modelSelection';
import { useModelSearch } from '../useModelSearch';
import type { SideChatControls } from './useSideChat';

/** Mobile sheets use the main composer's fields, with changes confined to this side draft. */
export function useSideChatPicker(chat: SideChatControls) {
  const { models, selection, session, canChooseModel } = chat;
  const [page, setPage] = useState<'closed' | 'settings' | 'models'>('closed');
  const search = useModelSearch(models);
  const disabled = !canChooseModel || !models.length;
  useEffect(() => { if (disabled) setPage('closed'); }, [disabled]);

  const settings: ComposerSettings = { ...selection, access: 'read-only' };
  const fields = page === 'closed' ? [] : composerSettingsFields(models, settings)
    .filter(entry => entry.field === 'model' || entry.field === 'effort');
  const open = () => setPage('settings');
  const openModels = () => { search.setSearch(''); setPage('models'); };
  const choose = (model: string) => {
    if (disabled) return;
    session.chooseModel(resolveModelSelection(models, { model, effort: '' }));
    open();
  };
  const change = (field: SettingField, effort: string) => {
    if (!disabled && field === 'effort') session.chooseModel({ model: selection.model, effort });
  };
  return { ...search, settings, fields, disabled, open, openModels, choose, change,
    visible: !disabled && page !== 'closed', choosing: page === 'models', close: () => setPage('closed') };
}

export type SideChatPicker = ReturnType<typeof useSideChatPicker>;
