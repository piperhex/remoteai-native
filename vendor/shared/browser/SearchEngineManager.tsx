import { useState, type CSSProperties } from 'react';
import { Button, Input, theme } from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import type { MarketText } from '../provider-market/i18n';
import { BrowserDataView } from './data/BrowserDataView';
import { searchEngines, validSearchTemplate } from './searchEngine';
import type { useSearchEngine } from './useSearchEngine';
import './searchEngines.less';

type SearchSettings = ReturnType<typeof useSearchEngine>;

export function SearchEngineManager({ t, search }: { t: MarketText; search: SearchSettings }) {
  const [adding, setAdding] = useState(false);
  const { token } = theme.useToken();
  const entries = [
    ...searchEngines.map(item => ({ id: item.id, name: t(item.label),
      template: `${item.url}?${item.parameter}=%s`, builtIn: true })),
    ...search.custom.map(item => ({ ...item, builtIn: false })),
  ];
  const colors = { '--engine-muted': token.colorTextSecondary, '--engine-border': token.colorSplit } as CSSProperties;
  return <div className="browser-search-page" style={colors}>
    <BrowserDataView title={t('market.browserSearchManage')}>
      {adding ? <SearchEngineForm t={t} save={search.add} close={() => setAdding(false)} />
        : <Button icon={<Plus size="1em" />} onClick={() => setAdding(true)}>{t('market.browserSearchAdd')}</Button>}
      {search.saveError && <p role="alert" style={{ color: token.colorError }}>{t('market.browserSearchSaveFailed')}</p>}
      <ul className="browser-engine-list">
        {entries.map(entry => <li key={entry.id}>
          <div><strong>{entry.name}</strong><small>{entry.template}</small></div>
          {entry.builtIn ? <small>{t('market.browserSearchBuiltIn')}</small>
            : <Button type="text" danger icon={<Trash2 size="1.1em" />} onClick={() => search.remove(entry.id)}
                aria-label={t('market.browserSearchDelete', { name: entry.name })}>{t('market.bookmarkDelete')}</Button>}
        </li>)}
      </ul>
    </BrowserDataView>
  </div>;
}

function SearchEngineForm({ t, save, close }: { t: MarketText; save: SearchSettings['add']; close: () => void }) {
  const [name, setName] = useState(''), [template, setTemplate] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const invalid = submitted && !validSearchTemplate(template.trim());
  const { token } = theme.useToken();
  return <form className="browser-engine-form" onSubmit={event => {
    event.preventDefault(); setSubmitted(true);
    if (save(name, template)) close();
  }}>
    <label>{t('market.bookmarkName')}<Input autoFocus required value={name}
      onChange={event => setName(event.target.value)} /></label>
    <label>{t('market.browserSearchUrl')}<Input required value={template} aria-invalid={invalid}
      status={invalid ? 'error' : undefined} onChange={event => setTemplate(event.target.value)} /></label>
    <small>{t('market.browserSearchHint')}</small>
    {invalid && <span role="alert" style={{ color: token.colorError }}>{t('market.browserSearchInvalid')}</span>}
    <div><Button htmlType="submit" type="primary" disabled={!name.trim() || !template.trim()}>
      {t('market.browserSearchAdd')}</Button><Button onClick={close}>{t('market.cancel')}</Button></div>
  </form>;
}
