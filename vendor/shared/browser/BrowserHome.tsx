import { ChevronRight } from 'lucide-react';
import { DEFAULT_FONT_SIZE, useGlobalFontSize } from '../appearance/fontSize';
import type { MarketText } from '../provider-market/i18n';
import type { ThemeColor } from '../theme/mode';
import { useBookmarks } from './bookmarks/context';
import { homeShortcuts } from './bookmarks/homeShortcuts';
import './browserHome.less';

const themeColor: ThemeColor = (fallback, role) => `var(--app-${role}, ${fallback})`;

export function BrowserHome({ t, width, visit, bookmarks }: {
  t: MarketText; width: number; visit: (url: string) => void; bookmarks: () => void;
}) {
  const scale = useGlobalFontSize() / DEFAULT_FONT_SIZE;
  const { items, total, columns } = homeShortcuts(useBookmarks().entries, width, scale, themeColor);
  return <section className="browser-home" aria-label={t('market.browserHome')}>
    <section className="browser-home-card">
      <button type="button" className="browser-home-heading" onClick={bookmarks} aria-label={t('market.bookmarkAll')}>
        <span>{t('market.bookmarkAll')}</span>
        {total > 0 && <small>{total}</small>}
        <ChevronRight size={18} aria-hidden />
      </button>
      {!total ? <p>{t('market.browserHomeBookmarksHint')}</p>
        : <div className="browser-home-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {items.map(item => <button key={item.id} type="button" className="browser-home-link"
            aria-label={`${item.title} ${item.url}`} onClick={() => visit(item.url)}>
            <span aria-hidden style={{ color: item.color, backgroundColor: item.background }}>{item.initial}</span>
            <span dir="auto">{item.title}</span>
          </button>)}
        </div>}
    </section>
    <section className="browser-home-card">
      <h2 className="browser-home-heading">{t('market.browserHomeMappings')}</h2>
      <p>{t('market.browserHomeMappingsWebHint')}</p>
    </section>
  </section>;
}
