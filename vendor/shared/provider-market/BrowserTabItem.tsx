import type { BrowserReferenceActions } from '../browser/references/menuSelection';
import { X } from 'lucide-react';
import { BrowserTabContextMenu } from './BrowserTabContextMenu';
import type { BrowserTab } from './browserState';
import type { MarketText } from './i18n';
import { BrowserTabIcon } from './BrowserTabIcon';

interface Props {
  tab: BrowserTab; tabs: BrowserTab[]; active: boolean; loading: boolean; menuOpen: boolean; t: MarketText;
  select: (id: string) => void; close: (id: string) => void; closeTabs: (ids: string[]) => void;
  setMenuOpen: (open: boolean) => void;
  reference?: BrowserReferenceActions; descriptionId?: string; annotate?: (id: string) => void;
}

export function BrowserTabItem({ tab, tabs, active, loading, menuOpen, t, select, close, closeTabs, setMenuOpen,
  descriptionId, annotate, reference }: Props) {
  const name = tab.title || t('market.browserNewTab');
  const index = tabs.findIndex(entry => entry.id === tab.id);
  return <BrowserTabContextMenu tab={tab} tabs={tabs} t={t} closeTabs={closeTabs} annotate={annotate} reference={reference}
    open={menuOpen} setOpen={setMenuOpen}>
    {gesture => <div {...gesture} className={`pm-browser-tab${active ? ' active' : ''}`}
      data-overflow-tab data-path={tab.id} data-active={active}>
      <button type="button" role="tab" id={`tab-${tab.id}`} aria-selected={active} tabIndex={active ? 0 : -1}
        aria-controls={`page-${tab.id}`} aria-busy={loading} aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={() => select(tab.id)} aria-describedby={descriptionId} onKeyDown={event => {
          const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1,
            Home: -index, End: tabs.length - index - 1 };
          if (!(event.key in offsets)) return;
          event.preventDefault(); select(tabs[(index + offsets[event.key] + tabs.length) % tabs.length].id);
        }}><BrowserTabIcon tab={tab} loading={loading} /><span>{name}</span></button>
      <button type="button" aria-label={t('market.browserCloseTab', { name })}
        onClick={() => close(tab.id)}><X size={14} /></button>
    </div>}
  </BrowserTabContextMenu>;
}
