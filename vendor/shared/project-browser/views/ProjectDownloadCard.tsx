import { useRef, useState, type MouseEvent } from 'react';
import { ResourceDownloadCard } from '../../file-preview/ResourceDownloadCard';
import { FileDownloadControl } from '../../downloads/FileDownloadControl';
import { animateDownloadToNavigation, downloadOrigin } from '../../downloads/downloadFeedback';
import type { BrowserHost } from '../entryActions';
import type { ProjectFileTarget } from '../protocol';
import { browserError } from '../useProjectTree';

export function ProjectDownloadCard({ file, connected, download }: {
  file: ProjectFileTarget; connected: boolean; download?: BrowserHost['download'];
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const start = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!connected || !download || pending.current) return;
    const origin = downloadOrigin(event);
    pending.current = true; setBusy(true); setMessage('');
    try {
      setMessage(await download(file));
      animateDownloadToNavigation(origin);
    } catch (error) {
      setMessage(browserError(error));
    } finally {
      pending.current = false; setBusy(false);
    }
  };
  return <ResourceDownloadCard path={file.path}>
    <FileDownloadControl action="download" disabled={!connected || !download || busy}
      onAction={start} message={message} />
  </ResourceDownloadCard>;
}
