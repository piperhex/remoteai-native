import { useMemo, type ReactNode } from 'react';
import { message } from 'antd';
import { PdfDownloadContext, type PdfDownload } from '../file-preview/PdfDownload';
import { uiText } from '../localization/uiText';
import { animateDownloadToNavigation, downloadOrigin } from './downloadFeedback';
import { portableFilename } from './portableFilename';

/** Preserve the exact bytes shown to the user, even if the remote file changes or goes offline. */
export function managedPdfDownload(owner: string, deviceName?: string): PdfDownload {
  return async (file, name, button, url) => {
    const origin = downloadOrigin({ currentTarget: button });
    const path = portableFilename(/\.pdf$/i.test(name) ? name : name + '.pdf');
    // Chat links also import the navigation context. Load the manager and mobile
    // sharing dependencies only when the reader actually saves a PDF.
    const { downloadManager } = await import('./manager');
    await downloadManager.addExport({ owner, deviceId: 'browser', scope: 'computer', path,
      deviceName: deviceName || uiText('client.configLabels.builtInBrowser') },
    file.slice(0, file.size, 'application/pdf'), url);
    pdfDownloadAdded(origin);
  };
}

export function pdfDownloadAdded(origin: ReturnType<typeof downloadOrigin>) {
  animateDownloadToNavigation(origin);
  void message.success({ content: uiText('client.downloads.addedToDownloads'),
    style: { maxWidth: 400, marginInline: 'auto' } });
}

export function PdfDownloads({ owner, children }: { owner?: string; children: ReactNode }) {
  const download = useMemo(() => owner ? managedPdfDownload(owner) : undefined, [owner]);
  return <PdfDownloadContext.Provider value={download}>{children}</PdfDownloadContext.Provider>;
}
