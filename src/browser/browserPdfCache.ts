import { randomUUID } from 'expo-crypto';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { portableFilename } from '../../vendor/shared/downloads/portableFilename';
import { browserDownloadTask, suggestedFilename, transferBrowserDownload,
  type BrowserDownloadRequest } from '../downloads/browserDownload';
import type { BrowserExport, BrowserExportMetadata } from '../downloads/browserExport';

const { fs } = ReactNativeBlobUtil;
const mimeType = 'application/pdf';

export function pdfName(name: string, type?: string) {
  const filename = portableFilename(name || 'document');
  const pdf = /\.pdf$/i.test(filename);
  if (!pdf && type?.split(';')[0].trim().toLowerCase() !== mimeType) return;
  // Keep the extension within the browser's 60-character filename limit.
  const stem = pdf ? filename.slice(0, -4) : filename;
  return [...stem].slice(0, 56).join('') + (pdf ? filename.slice(-4) : '.pdf');
}

export interface CachedPdf {
  file: string;
  metadata: BrowserExportMetadata;
  discard: () => Promise<void>;
}

function cache(metadata: BrowserExportMetadata) {
  const directory = `${fs.dirs.CacheDir}/pdf-${randomUUID()}`;
  return {
    directory, file: `${directory}/${metadata.name}`, metadata: { ...metadata, mimeType },
    async discard() { if (await fs.exists(directory)) await fs.unlink(directory); },
  };
}

/** Read a private response in its original WebView without publishing a download. */
export async function capturePdf(metadata: BrowserExportMetadata, open: (pdf: CachedPdf) => void):
  Promise<BrowserExport> {
  const { size } = metadata;
  const pdf = cache(metadata);
  let received = 0;
  let handedOff = false;
  await fs.mkdir(pdf.directory);
  try { await fs.writeFile(pdf.file, '', 'base64'); }
  catch (error) { await pdf.discard(); throw error; }
  return {
    previewOnly: true,
    async write(offset, data, bytes) {
      if (!bytes || offset !== received || received + bytes > size) throw new Error('client.filePreview.unavailable');
      await fs.appendFile(pdf.file, data, 'base64');
      received += bytes;
    },
    async finish() {
      if (received !== size || Number((await fs.stat(pdf.file)).size) !== size) {
        throw new Error('client.filePreview.unavailable');
      }
      open(pdf);
      handedOff = true;
    },
    // Opening the reader can evict the original WebView before its final acknowledgement.
    async discard() { if (!handedOff) await pdf.discard(); },
  };
}

/** The ordinary browser transport keeps the device's cookies and redirect handling. */
export function websitePdf(owner: string, request: BrowserDownloadRequest) {
  const pageUrl = request.downloadUrl;
  let basename = pageUrl.split(/[?#]/)[0].split('/').at(-1) ?? '';
  try { basename = decodeURIComponent(basename); } catch { /* Keep an undecodable encoded name. */ }
  const name = pdfName(suggestedFilename(request) || basename, request.mimeType);
  if (!name) return;
  const task = browserDownloadTask(owner, randomUUID(), { downloadUrl: pageUrl, downloadName: name,
    userAgent: request.userAgent, mimeType });
  return { name, async load(signal: AbortSignal): Promise<CachedPdf> {
    const pdf = cache({ name, pageUrl, downloadUrl: task.website?.url, size: 0, mimeType });
    try {
      await transferBrowserDownload({ task, directory: pdf.directory, signal, update: () => {} });
      pdf.metadata.size = task.size;
      return pdf;
    } catch (error) { await pdf.discard(); throw error; }
  } };
}
