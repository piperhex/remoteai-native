import type { MessageKey } from '@remoteai/i18n';

/** Keep deployment subpaths, but never store credentials or append auth routes to a query or fragment. */
export function normalizeLoginServer(value: string, invalid: (key: MessageKey) => Error): string {
  const raw = value.trim();
  if (!/^https?:\/\//i.test(raw)) {
    throw invalid('client.mobile.theServerUrlMustStartWithHttpOrHttps');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalid('client.mobile.enterAValidServerUrlSuchAsHttpsApiExample');
  }
  if (url.username || url.password || /[?#\\\s]/.test(raw) || /^https?:\/\/\//i.test(raw)) {
    throw invalid('client.mobile.enterAValidServerUrlSuchAsHttpsApiExample');
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}
