import { useEffect, useState } from 'react';
import { ACCESS_OPTIONS, type ComposerSettings } from '../../remote-chat/composer';
import { composerSettingsFields, type SettingField } from '../../remote-chat/settingsMenu';
import { resolveModelSelection } from '../modelSelection';
import { useModelSearch } from '../useModelSearch';
import type { SideChatControls } from './useSideChat';

/** Mobile sheets use the main composer's fields, with changes confined to this side draft. */
export function useSideChatPicker(chat: SideChatControls) {
  const { models, selection, session, canChooseModel, access, canChooseAccess } = chat;
  const [page, setPage] = useState<'closed' | 'access' | 'settings' | 'models'>('closed');
  const search = useModelSearch(models);
  const disabled = !canChooseModel || !models.length;
  const pickingAccess = page === 'access';
  const unavailable = pickingAccess ? !canChooseAccess : disabled;
  useEffect(() => { if (unavailable) setPage('closed'); }, [unavailable]);

  const settings: ComposerSettings = { ...selection, access: access ?? 'read-only' };
  const accessOption = ACCESS_OPTIONS.find(option => option.value === access);
  const fields = page === 'closed' ? [] : composerSettingsFields(models, settings)
    .filter(entry => pickingAccess ? entry.field === 'access' : entry.field !== 'access');
  const open = () => setPage('settings');
  const openAccess = () => setPage('access');
  const openModels = () => { search.setSearch(''); setPage('models'); };
  const choose = (model: string) => {
    if (disabled) return;
    session.chooseModel(resolveModelSelection(models, { model, effort: '' }));
    open();
  };
  const change = (field: SettingField, value: string) => {
    if (!disabled && field === 'effort') session.chooseModel({ model: selection.model, effort: value });
    if (canChooseAccess && field === 'access') {
      const option = ACCESS_OPTIONS.find(entry => entry.value === value);
      if (option) session.chooseAccess(option.value);
    }
  };
  return { ...search, settings, fields, accessOption, pickingAccess, disabled, open, openAccess, openModels, choose, change,
    visible: !unavailable && page !== 'closed', choosing: page === 'models', close: () => setPage('closed') };
}

export type SideChatPicker = ReturnType<typeof useSideChatPicker>;
