import { EFFORT_LABELS, type ComposerSettings } from '../remote-chat/composer';
import { composerSettingsFields, type SettingsFieldState } from '../remote-chat/settingsMenu';
import { resolveModelSelection } from '../conversation/modelSelection';
import { cliPickerModels } from './modelSelection';
import { cliModeLabel } from './modeLabels';
import type { CliController, CliState } from './controller';
import { canChangeMode, modeOptions } from './sessionModes';

const COMPACT_MODE_LABELS: Record<string, string> = {
  plan: 'client.mobile.plan', acceptEdits: 'client.chat.edit.051836', autoEdit: 'client.chat.edit.051836',
  auto_edit: 'client.chat.edit.051836', auto: 'client.mobile.auto',
  bypassPermissions: 'client.shared.fullAccess', yolo: 'client.shared.fullAccess',
};

/** Share presentation while preserving each CLI's model, effort and permission identifiers. */
export function cliSettingsFields(state: CliState, connected: boolean,
  selection?: ComposerSettings): SettingsFieldState[] {
  if (state.engine === 'codex') return [];
  const { engine, catalog, selected } = state;
  const disabled = !connected || state.busy || selected?.status === 'running' || Boolean(selected?.archived);
  const model = catalog?.models.find(entry => entry.id === state.model);
  const speed = selection?.speed ? composerSettingsFields([], selection).filter(item => item.field === 'speed') : [];
  return [
    { field: 'model', label: 'client.shared.model', value: state.model, disabled,
      options: (catalog?.models ?? []).map(entry => ({ value: entry.id, label: entry.label })) },
    { field: 'effort', label: 'client.shared.reasoningEffort', value: state.effort, disabled,
      options: (model?.efforts ?? []).map(entry => ({ value: entry.id,
        label: EFFORT_LABELS[entry.id] ?? entry.label })) },
    ...speed,
    { field: 'access', label: 'client.cliGui.mode', value: state.mode, disabled: !connected || !canChangeMode(state),
      options: modeOptions(state).map(entry => ({ value: entry.id, label: cliModeLabel(engine, entry),
        shortLabel: entry.id === 'default' && engine === 'claude' ? 'client.shared.askForApproval'
          : COMPACT_MODE_LABELS[entry.id] })) },
  ];
}

export function changeCliSetting(controller: CliController, field: SettingsFieldState['field'], value: string) {
  if (field === 'access') return controller.changeMode(value);
  if (field === 'effort') return controller.patch({ effort: value });
  if (field === 'model') {
    const models = controller.getSnapshot().catalog?.models ?? [];
    controller.patch(resolveModelSelection(cliPickerModels(models), { model: value, effort: '' }));
  }
}
