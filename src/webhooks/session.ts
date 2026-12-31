import { indexPath, settingsPath, webhookClient } from '../../vendor/shared/webhooks/protocol';
import { authorizedRequest } from '../api/adminSession';
import type { AuthSession } from '../types';
import type { WebhookEvent } from '../../vendor/shared/webhooks/useWebhookNotice';

export function createWebhookSession(session: AuthSession) {
  const listeners = new Set<(event: WebhookEvent) => void>();
  const client = webhookClient(session.baseUrl, async request => {
    const response = await authorizedRequest(session, request ? settingsPath : indexPath, {
      method: request ? 'POST' : 'GET',
      headers: request ? { 'Content-Type': 'application/json' } : undefined,
      body: request && JSON.stringify(request),
      cache: 'no-store', redirect: 'error', timeoutMs: 35_000,
    });
    const data: unknown = await response.json().catch(() => undefined);
    return { status: response.status, data };
  });
  return {
    client,
    subscribe(listener: (event: WebhookEvent) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    notify(event: WebhookEvent) {
      void client.pending.refresh(true);
      listeners.forEach(listener => listener(event));
    },
  };
}

export type WebhookSession = ReturnType<typeof createWebhookSession>;
