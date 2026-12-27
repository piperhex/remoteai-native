import { useMenuSelection, type BrowserReferenceActions } from './references/menuSelection';
import { useEffect, useState, type ReactElement } from 'react';
import { message } from 'antd';
import { ThreadContextMenu } from '../chat/ThreadContextMenu';
import { copyBrowserImage, saveBrowserImage } from '../clipboardImage';
import { uiText } from '../localization/uiText';
import type { MarketText } from '../provider-market/i18n';
import { useSearchEngine } from './useSearchEngine';
import { selectionSearch } from './selectionSearch';

/** Remote page images have no native webpage menu. Retain their copy/save actions here. */
export function BrowserPreviewMenu({ active, source, annotate, reference, readSelection, onPopup, t, children }: {
  readSelection: () => Promise<string>; onPopup: (url: string) => void;
  active: boolean; source: string; annotate?: () => void; reference?: BrowserReferenceActions; t: MarketText; children: ReactElement;
}) {
  const selection = useMenuSelection();
  const search = selectionSearch(t, useSearchEngine().engine, selection.text, onPopup);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<{ source: string; annotate?: () => void; reference?: BrowserReferenceActions }>();
  useEffect(() => { if (!active) setOpen(false); }, [active]);
  const perform = async (action: 'copy' | 'save') => {
    setOpen(false);
    if (!selected) return;
    try {
      if (action === 'copy') await copyBrowserImage(selected.source);
      else await saveBrowserImage(selected.source);
    } catch {
      void message.error({ content: uiText(action === 'copy' ? 'client.clipboard.imageCopySaveInstead'
        : 'client.errors.theOperationFailedPleaseTryAgain'), style: { maxWidth: 400, marginInline: 'auto' } });
    }
  };
  return <ThreadContextMenu open={open && active} disabled={!active} onOpenChange={value => {
    selection.open(value ? reference : undefined, value ? readSelection() : '');
    setOpen(value); if (value) setSelected({ source, annotate, reference });
  }} menu={{ 'aria-label': t('market.browserTabActions'), items: [
    ...(selection.quote ? [{ key: 'selection', label: t('market.browserQuoteSelection'),
      onClick: () => { setOpen(false); selection.quote?.(); } }] : []),
    { key: 'reference', label: t('market.browserReferencePage'), disabled: !reference,
      onClick: () => { setOpen(false); selected?.reference?.page(); } },
    { key: 'annotate', label: t('market.browserAnnotateAndReference'), disabled: !annotate,
      onClick: () => { setOpen(false); selected?.annotate?.(); } },
    { type: 'divider' },
    ...(search ? [{ key: 'search', label: search.label, onClick: () => { setOpen(false); search.run(); } }] : []),
    { key: 'copy', label: uiText('client.workspaceActions.copyImage'), onClick: () => { void perform('copy'); } },
    { key: 'save', label: uiText('client.shared.downloadImage'), onClick: () => { void perform('save'); } },
  ] }}>{children}</ThreadContextMenu>;
}
