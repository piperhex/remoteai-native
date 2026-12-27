import { lazy, Suspense, useEffect, useState } from 'react';
import { randomUUID } from '../../crypto/randomUUID';
import { portableFilename } from '../../downloads/portableFilename';
import { fileResourceUrl } from '../../file-preview/resourceAddress';
import type { BrowserResource } from '../../file-preview/workspace/browserResources';
import { uiText } from '../../localization/uiText';

const PdfPreview = lazy(() => import('../../file-preview/PdfPreview'));

function WebPdf({ loading, name }: { loading: Promise<Blob>; name: string }) {
  const [file, setFile] = useState<Blob>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void loading.then(value => { if (current) setFile(value); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [loading]);
  const feedback = <p className="file-preview-feedback" role="status">
    {uiText(failed ? 'client.filePreview.pdfUnavailable' : 'client.projectBrowser.loading')}</p>;
  return file ? <Suspense fallback={feedback}><PdfPreview file={file} name={name} /></Suspense> : feedback;
}

export function websitePdfResource(url: URL, filename: string): BrowserResource {
  const controller = new AbortController();
  const name = portableFilename(/\.pdf$/i.test(filename) ? filename : (filename || 'document') + '.pdf');
  // Capture transient blob URLs in the click stack, before the originating page can revoke them.
  const loading = fetch(url, { credentials: 'same-origin', signal: controller.signal,
    mode: url.protocol === 'data:' ? 'cors' : 'same-origin' }).then(response => {
    if (!response.ok) throw new Error('client.filePreview.pdfUnavailable');
    return response.blob();
  });
  // A tab may be closed before its first render. WebPdf handles the error while mounted.
  void loading.catch(() => undefined);
  return { key: randomUUID(), title: name, url: fileResourceUrl(`/Downloads/${name}`),
    render: () => <WebPdf loading={loading} name={name} />, release: () => controller.abort() };
}
