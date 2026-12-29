import { ClientUpdatesConnection } from './clientUpdates';

export interface AuthorizationResult { status: 'complete' | 'failed'; message?: string }
export interface AuthorizationCheck { busy: boolean; run: () => Promise<void> }
interface Options {
  baseUrl: string;
  sessionId: string;
  embedded: boolean;
  expiresIn: number;
  accessToken: () => string | undefined;
  recoverAuthentication: (token?: string) => Promise<void>;
  checkStatus: () => Promise<{ status: 'pending' | 'complete' | 'failed'; message?: string }>;
  manual: (check: AuthorizationCheck) => void;
  checkError: (cause: unknown) => void;
}

/** A private, short-lived subscription; never replay an authorization result in the global topic store. */
export function watchAccountAuthorization(options: Options, finish: (result: AuthorizationResult) => void) {
  let active = true;
  let checking = false;
  const connection = new ClientUpdatesConnection({
    baseUrl: options.baseUrl,
    topics: ['oauth'],
    credentials: () => {
      const accessToken = options.accessToken();
      return accessToken ? { accessToken, sessionId: options.sessionId, embedded: options.embedded } : undefined;
    },
    recoverAuthentication: options.recoverAuthentication,
    fallback: enableManualCheck,
    snapshot: (_, data) => {
      if (!data || typeof data !== 'object' || !('status' in data)) return;
      if (data.status === 'complete' || data.status === 'failed') {
        complete({ status: data.status,
          message: 'message' in data && typeof data.message === 'string' ? data.message : undefined });
      }
    },
    error: (_, code) => {
      if (code === 'unknown_topic') enableManualCheck();
      if (code === 'expired' || code === 'forbidden') complete({ status: 'failed' });
    },
  });
  const timer = setTimeout(() => complete({ status: 'failed' }), Math.max(1, options.expiresIn) * 1000);
  // Older servers need an explicit user action. Keep the original expiry, never schedule status requests.
  function enableManualCheck() {
    connection.stop();
    if (active && options.accessToken()) options.manual({ busy: false, run: check });
  }
  async function check() {
    if (!active || checking || !options.accessToken()) return;
    checking = true;
    options.manual({ busy: true, run: check });
    try {
      const result = await options.checkStatus();
      if (result.status === 'complete' || result.status === 'failed') {
        complete({ status: result.status, message: result.message });
      }
    } catch (cause) {
      if (active && options.accessToken()) options.checkError(cause);
    } finally {
      checking = false;
      if (active && options.accessToken()) options.manual({ busy: false, run: check });
    }
  }
  function stop() {
    active = false;
    clearTimeout(timer);
    connection.stop();
  }
  function complete(result: AuthorizationResult) {
    if (!active) return;
    stop();
    if (options.accessToken()) finish(result);
  }
  connection.start();
  return stop;
}
