import { processOutputs } from './processDetails';
import type { Item, Model } from './types';

/** Codex omits the tool for text-only models. Older catalogs can lack this field. */
export function textOnlyChat(models: readonly Model[], model: string) {
  const current = model ? models.find(entry => entry.model === model) : models.find(entry => entry.isDefault);
  const inputs = current?.inputModalities;
  return Array.isArray(inputs) && inputs.includes('text') && !inputs.includes('image');
}

const reasons = {
  unavailable: 'client.imageGeneration.unavailable',
  auth: 'client.imageGeneration.auth',
  access: 'client.imageGeneration.access',
  unsupported: 'client.imageGeneration.unsupported',
  limit: 'client.imageGeneration.limit',
  invalid: 'client.imageGeneration.invalid',
  temporary: 'client.imageGeneration.temporary',
  failed: 'client.imageGeneration.failed',
} as const;

export function imageFailureKey(item: Item) {
  if (item.type !== 'imageGeneration' || (item.status !== 'failed' && !item.failure)) return null;
  const reason = item.imageFailure;
  if (reason && Object.prototype.hasOwnProperty.call(reasons, reason)) return reasons[reason as keyof typeof reasons];
  return reasons.failed;
}

/** A turn can complete successfully after an image request failed. Keep that failure visible once. */
export function imageFailureKeys(items: Item[]) {
  const failures = processOutputs(items).flatMap(item => {
    const key = imageFailureKey(item);
    return key ? [key] : [];
  });
  return [...new Set(failures)];
}
