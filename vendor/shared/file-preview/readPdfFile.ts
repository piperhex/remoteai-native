import { checkFilePreviewSize } from '../remote-chat/policy';
import { readPreviewBlob } from './readPreviewBlob';

export async function readPdfFile(options: {
  url: string; signal: AbortSignal; size?: number; remote: boolean;
}): Promise<Blob> {
  const check = (size: number) => { if (options.remote) checkFilePreviewSize(size); };
  return readPreviewBlob({ ...options, check, type: 'application/pdf' });
}
