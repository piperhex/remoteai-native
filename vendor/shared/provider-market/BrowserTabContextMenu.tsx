import { useMenuSelection, type BrowserReferenceActions } from '../browser/references/menuSelection';
import { useRef, useState, type ReactElement } from 'react';
import { Dropdown } from 'antd';
import { useThreadLongPress } from '../chat/useThreadLongPress';
import { browserTabsToClose, type BrowserTabCloseAction } from './browserTabCommands';
import type { BrowserTab } from './browserState';
import type { MarketKey, MarketText } from './i18n';

const CLOSE_ACTIONS: { action: BrowserTabCloseAction; label: MarketKey }[] = [
  { action: 'close', label: 'market.close' },
  { action: 'closeOthers', label: 'market.browserCloseOtherTabs' },
  { action: 'closeRight', label: 'market.browserCloseRightTabs' },
];

export function BrowserTabContextMenu({ tab, tabs, t, closeTabs, annotate, reference, open, setOpen, compact, children }: {
  tab: BrowserTab; tabs: BrowserTab[]; t: MarketText;
  closeTabs: (ids: string[]) => void; annotate?: (id: string) => void;
  reference?: BrowserReferenceActions;
  compact?: boolean; open?: boolean; setOpen?: (value: boolean) => void;
  children: (gesture: ReturnType<typeof useThreadLongPress>, expanded: boolean) => ReactElement;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const expanded = open ?? localOpen;
  const change = setOpen ?? setLocalOpen;
  const selection = useMenuSelection();
  const selectedReference = useRef(reference);
  const trigger = useRef<HTMLElement | null>(null);
  const gesture = useThreadLongPress(press => {
    press.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
      clientX: press.x, clientY: press.y }));
  }, { nativeContextMenu: true });
  return <Dropdown trigger={['contextMenu']} open={expanded} autoFocus onOpenChange={value => {
    selection.open(value ? reference : undefined);
    if (value) selectedReference.current = reference;
    change(value);
  }}
    overlayClassName={compact ? 'pm-browser-tab-menu browser-tab-card-menu' : 'pm-browser-tab-menu'}
    menu={{ 'aria-label': t('market.browserTabActions'),
      onKeyDown: event => {
        if (event.key !== 'Escape') return;
        event.preventDefault(); event.stopPropagation(); change(false); trigger.current?.focus({ preventScroll: true });
      },
      items: [...CLOSE_ACTIONS.map(({ action, label }) => {
        const ids = browserTabsToClose(tabs, tab.id, action);
        return { key: action, disabled: !ids.length, 'aria-keyshortcuts': action === 'close' ? 'Control+w' : undefined,
          label: action === 'close' ? <span className="pm-browser-menu-shortcut">{t(label)}<kbd aria-hidden>Ctrl+W</kbd>
          </span> : t(label), onClick: () => { change(false); closeTabs(ids); } };
      }), ...(selection.quote ? [{ key: 'selection', label: t('market.browserQuoteSelection'),
        onClick: () => { change(false); selection.quote?.(); } }] : []),
      { key: 'reference', label: t('market.browserReferencePage'), disabled: !reference,
        onClick: () => { change(false); selectedReference.current?.page(); } },
      { key: 'annotate', label: t('market.browserAnnotateAndReference'), disabled: !annotate,
        onClick: () => { change(false); annotate?.(tab.id); } }],
    }}>
    {children({ ...gesture, onContextMenu: event => {
      const element = event.currentTarget;
      trigger.current = element.querySelector<HTMLElement>('[role="tab"]') ?? element;
      trigger.current.focus({ preventScroll: true });
      gesture.onContextMenu(event);
    } }, expanded)}
  </Dropdown>;
}
