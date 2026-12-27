import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Copy, Download } from 'lucide-react';
import { canReadBrowserImage, copyBrowserImage, saveBrowserImage } from '../clipboardImage';
import { EMPTY_IMAGE } from './ImageGallery';
import { ThreadContextMenu } from './ThreadContextMenu';

export type NativeImageMenu = (event: MouseEvent, currentSource: () => string | undefined, original?: string) => void;

interface Options {
  source: string;
  original?: string;
  contextMenu?: NativeImageMenu;
  translate: (key: string) => string;
}

function displayedSource(image: HTMLImageElement | null) {
  if (image?.isConnected && image.naturalWidth && image.currentSrc !== EMPTY_IMAGE) return image.currentSrc;
}

export function usePreviewImageMenu({ source, original, contextMenu, translate: t }: Options) {
  const [selection, select] = useState<HTMLImageElement | null>(null);
  const [feedback, setFeedback] = useState('');
  const busy = useRef(false);
  const perform = async (action: 'copy' | 'save') => {
    const url = displayedSource(selection);
    select(null);
    if (!url || busy.current) return;
    busy.current = true;
    setFeedback(action === 'copy' ? t('client.workspaceActions.copyingImage') : '');
    try {
      if (action === 'copy') await copyBrowserImage(url);
      else await saveBrowserImage(url);
      setFeedback(action === 'copy' ? t('client.workspaceActions.imageCopied') : '');
    } catch {
      setFeedback(t(action === 'copy' ? 'client.clipboard.imageCopySaveInstead'
        : 'client.errors.theOperationFailedPleaseTryAgain'));
    } finally { busy.current = false; }
  };
  // Externally hosted images keep the browser's native save menu; no extra fetch is issued here.
  const browserMenu = !contextMenu && !selection && source !== EMPTY_IMAGE
    && !canReadBrowserImage(source);
  const renderStage = (stage: ReactNode) =>
    <ThreadContextMenu disabled={browserMenu} open={Boolean(selection)}
      onOpenChange={open => { if (!open) select(null); }}
      getPopupContainer={target => target.closest('dialog') ?? target}
      menu={{ items: [{ key: 'copy', icon: <Copy size={16} />, label: t('client.workspaceActions.copyImage'),
        onClick: () => void perform('copy') },
        { key: 'save', icon: <Download size={16} />, label: t('client.shared.downloadImage'),
          onClick: () => void perform('save') }] }}>
      <div className={browserMenu ? 'cs-image-browser-menu' : 'cs-image-menu-target'} tabIndex={0}
        onContextMenuCapture={event => {
          if (browserMenu || busy.current) return;
          const image = event.currentTarget.querySelector('img');
          const url = displayedSource(image);
          if (!url) return;
          if (contextMenu) contextMenu(event, () => displayedSource(image), url === original ? original : undefined);
          else { setFeedback(''); select(image); }
        }}>{stage}</div>
    </ThreadContextMenu>;
  return { renderStage, feedback, onEscape: selection ? () => select(null) : undefined };
}
