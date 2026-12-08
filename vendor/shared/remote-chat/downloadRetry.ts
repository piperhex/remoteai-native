import { BulkError } from './bulkLimits';
import { DownloadCancelled, DownloadValidationError } from './fileDownload';
import { DownloadPolicyError } from './policy';

import { DEFAULT_RETRY_SETTINGS, type RetrySettings } from '../downloads/retrySettings';

export function canRetryDownload(error: unknown) {
  if (error instanceof DownloadCancelled || error instanceof DownloadPolicyError
    || error instanceof DownloadValidationError) return false;
  if (error instanceof BulkError) return ['PATH_UNAVAILABLE', 'EPOCH_EXPIRED', 'RESOURCE_LIMIT'].includes(error.code);
  return !(error instanceof Error && ['AbortError', 'QuotaExceededError'].includes(error.name));
}

/** Counts failures per task; a manually resumed task gets a fresh budget. */
export class DownloadRetry {
  private attempts = new Map<string, { count: number; limit: number }>();

  next(id: string, settings: RetrySettings = DEFAULT_RETRY_SETTINGS) {
    const count = this.attempt(id);
    if (count >= settings.maxRetries) return undefined;
    this.attempts.set(id, { count: count + 1, limit: settings.maxRetries });
    return settings.intervalSeconds * 1_000;
  }

  clear(id: string) { this.attempts.delete(id); }
  attempt(id: string) { return this.attempts.get(id)?.count ?? 0; }
  limit(id: string) { return this.attempts.get(id)?.limit ?? 0; }
}
