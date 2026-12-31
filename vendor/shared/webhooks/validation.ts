import type { MessageKey } from '../localization/messages';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class WebhookError extends Error {
  constructor(readonly key: MessageKey) { super(key); }
}

export function invalid(): never { throw new WebhookError('client.webhooks.failed'); }
