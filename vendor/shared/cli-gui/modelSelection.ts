import { modelSelectionError, resolveModelSelection, type ModelSelection } from '../conversation/modelSelection';
import type { Model } from '../conversation/types';
import type { CliCatalog, CliModel } from './types';

/** Project the host's accepted list onto the same fields as the CLI account bridge. */
export function proxyCliModels(models: Model[]): CliModel[] {
  return models.map(model => ({ id: model.model, label: model.displayName || model.model,
    ...(model.antigravity && { antigravity: true }),
    ...(model.effortSuffix && { effortSuffix: true }),
    isDefault: model.isDefault, defaultEffort: model.defaultReasoningEffort,
    efforts: model.supportedReasoningEfforts.map(level => ({
      id: level.reasoningEffort, label: level.description,
    })),
  }));
}

/** Adapt the active CLI catalog to the shared picker without consulting the Codex catalog. */
export function cliPickerModels(models: CliModel[]): Model[] {
  return models.map(model => ({ id: model.id, model: model.id, displayName: model.label,
    ...(model.antigravity && { antigravity: true }),
    ...(model.effortSuffix && { effortSuffix: true }),
    isDefault: Boolean(model.isDefault), defaultReasoningEffort: model.defaultEffort ?? '',
    supportedReasoningEfforts: (model.efforts ?? []).map(effort => ({
      reasoningEffort: effort.id, description: effort.label,
    })),
  }));
}

/** Resolve an explicit model or a saved bridge route without substituting the default account model. */
export function cliRouteSelection(models: CliModel[], id?: string, effort?: string) {
  if (!id) return;
  const direct = models.find(model => model.id === id);
  if (direct) return { model: direct, effort };
  const selection = resolveModelSelection(cliPickerModels(models), { model: id, effort: effort ?? '' });
  const model = models.find(entry => entry.id === selection.model);
  if (model) return { model, effort: selection.effort };
}

/** Both sends and replacements must use a model and effort accepted by the current account. */
export function cliMessageSelection(state: ModelSelection & { catalog: CliCatalog | null }) {
  const models = state.catalog?.models ?? [];
  const options = cliPickerModels(models);
  const selection = resolveModelSelection(options, state);
  const error = modelSelectionError(options, selection);
  if (error) throw new Error(error);
  const chosen = state.model && models.find(entry => entry.id === selection.model);
  if (!chosen) throw new Error('client.cliGui.accountUnavailable');
  return { model: chosen.id, effort: cliRequestEffort(chosen, selection.effort) };
}

/** `none` is the picker sentinel. Omit it when the model has no reasoning parameter. */
export function cliRequestEffort(model: CliModel, effort?: string): string | undefined {
  const models = cliPickerModels([model]);
  const selection: ModelSelection = { model: model.id, effort: effort ?? '' };
  if (modelSelectionError(models, selection)) throw new Error('client.cliGui.invalidRequest');
  return model.efforts?.length ? resolveModelSelection(models, selection).effort : undefined;
}
