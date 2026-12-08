import { canRetryDownload } from '../../vendor/shared/remote-chat/downloadRetry';
import { normalizeFileError } from '../../vendor/shared/remote-chat/fileErrors';

export class DeviceNetworkError extends Error {}

/** Tag transport failures at the request boundary so disk and validation failures stay terminal. */
export async function downloadRequest<T>(request: () => Promise<T>): Promise<T> {
  try { return await request(); }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error
      && ['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(String(error.code))) throw error;
    if (!canRetryDownload(normalizeFileError(error))) throw error;
    throw new DeviceNetworkError('Download request interrupted', { cause: error });
  }
}
