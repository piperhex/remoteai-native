import BlobUtil from 'react-native-blob-util';
import { throwIfAborted } from '../../vendor/shared/http/requestDeadline';
import { createMailboxClient, requireSecureMailServer } from '../../vendor/shared/mailbox/client';
import { adminRequest } from '../api/client';
import type { AuthSession } from '../types';

// RN's XMLHttpRequest-based fetch cannot disable HTTP redirects. Prevent redirecting a JSON
// credential or message body using the native URLSession / OkHttp redirect policy on each request.
export async function fetchMailResponse(url: string, init: RequestInit) {
  requireSecureMailServer(url);
  throwIfAborted(init.signal);
  const method = init.method;
  if (method !== 'POST' && method !== 'GET' && method !== 'DELETE') throw new Error('client.mail.invalid');
  if (init.body && typeof init.body !== 'string') throw new Error('client.mail.invalid');
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, key) => { headers[key] = value; });
  const task = BlobUtil.config({ followRedirect: false, fileCache: false }).fetch(method, url, headers, init.body);
  const abort = () => { task.cancel(); };
  init.signal?.addEventListener('abort', abort);
  try {
    const response = await task;
    throwIfAborted(init.signal);
    const { status } = response.info();
    if (status >= 300 && status < 400) throw new Error('client.mail.unavailable');
    const body: unknown = status === 204 ? null : await response.text();
    if (body !== null && typeof body !== 'string') throw new Error('client.mail.failed');
    return new Response(body, { status });
  } finally {
    init.signal?.removeEventListener('abort', abort);
  }
}

export function createNativeMailbox(session: AuthSession, loadUnread?: Parameters<typeof createMailboxClient>[1]) {
  return createMailboxClient((path, method, body, signal) => {
    requireSecureMailServer(session.baseUrl);
    return adminRequest(session, path, { method, body: body && JSON.stringify(body), signal,
      ...(path === '/api/mailbox/unread' && { timeoutMs: 60_000 }),
      ...(Array.isArray(body?.attachments) && { timeoutMs: 120_000 }) }, fetchMailResponse);
  }, loadUnread);
}
