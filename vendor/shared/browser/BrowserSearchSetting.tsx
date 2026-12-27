import { useState } from 'react';
import { Dropdown, theme } from 'antd';
import { ChevronDown, Search, Settings } from 'lucide-react';
import type { MarketText } from '../provider-market/i18n';
import { searchEngineId, searchEngines } from './searchEngine';
import type { useSearchEngine } from './useSearchEngine';
import './searchEngines.less';

export function BrowserSearchSetting({ t, search, manage }: {
  t: MarketText; search: ReturnType<typeof useSearchEngine>; manage: () => void;
}) {
  const { token } = theme.useToken();
  const [open, setOpen] = useState(false);
  const engines = [...searchEngines.map(item => ({ key: item.id, label: t(item.label) })),
    ...search.custom.map(item => ({ key: item.id, label: item.name }))];
  const selected = searchEngineId(search.engine);
  return <>
    <Dropdown trigger={['click']} placement="bottomRight" autoFocus open={open} onOpenChange={setOpen}
      getPopupContainer={trigger => trigger.parentElement!} overlayClassName="browser-search-dropdown"
      menu={{ selectable: true, selectedKeys: [selected], items: [...engines, { type: 'divider' },
        { key: 'manage', label: t('market.browserSearchManage'), icon: <Settings size="1em" /> }],
      onClick: ({ key }) => { setOpen(false); if (key === 'manage') manage(); else search.select(key); } }}>
      <button type="button" className="browser-settings-action browser-search-trigger" aria-haspopup="menu"
        aria-expanded={open}>
        <Search size="1.25em" /><span>{t('market.browserSearchEngine')}</span>
        <span className="browser-search-value">{engines.find(item => item.key === selected)?.label}</span>
        <ChevronDown size="1em" />
      </button>
    </Dropdown>
    {search.saveError && <span role="alert" style={{ color: token.colorError }}>
      {t('market.browserSearchSaveFailed')}</span>}
  </>;
}
