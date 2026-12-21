import { useEffect, useState } from 'react';
import { toByteArray } from 'base64-js';
import { canPreviewCompletedDownload } from '../downloads/previewCompletedDownload';
import { downloadProjectEntry } from '../project-browser/downloads';
import type { ProjectBrowserClient } from '../project-browser/protocol';
import { filePreviewKind } from '../file-preview/kinds';
import type { ExplorerEntry } from './model';
import { pathParts } from './model';

export function useMobileFilePreview(client: ProjectBrowserClient, entry: ExplorerEntry, uuid: () => string) {
  const [result, setResult] = useState<{ bytes: Uint8Array; file: { name: string; mime: string; size: number } }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const transfer = new AbortController();
    const checkSize = (size: number) => {
      if (!canPreviewCompletedDownload({ name: entry.name, size }, client.previewMode)) {
        throw new Error('client.filePreview.unavailable');
      }
    };
    setResult(undefined); setFailed(false);
    if (!client.transfer) { setFailed(true); return; }
    void downloadProjectEntry({ client: client.transfer, transferId: uuid(), signal: transfer.signal,
      file: { path: entry.path, cwd: pathParts(entry.path).at(-2)!.path }, checkSize,
      preview: filePreviewKind(entry.name) === 'pdf' ? 'pdf' : undefined, progress: () => {},
      target: async info => {
        const bytes = new Uint8Array(info.size);
        let offset = 0;
        return { write: async data => {
          const chunk = toByteArray(data); bytes.set(chunk, offset); offset += chunk.length;
        }, finish: async () => {
          if (!transfer.signal.aborted) setResult({ bytes, file: { name: entry.name, size: info.size, mime: info.mimeType } });
        }, dispose: async () => {} };
      },
    }).catch(() => { if (!transfer.signal.aborted) setFailed(true); });
    return () => transfer.abort();
  }, [client, entry, uuid]);
  return { result: result && { ...result, source: 'project:' + entry.path }, failed };
}
