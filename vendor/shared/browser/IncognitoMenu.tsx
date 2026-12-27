import { useRef } from 'react';
import { Dropdown } from 'antd';
import type { MarketText } from '../provider-market/i18n';
import { IncognitoIcon } from './IncognitoIcon';
import { Plus } from 'lucide-react';

export type IncognitoMenuKind = 'new' | 'exit';

export function IncognitoMenu({ kind, open, onOpenChange, add, exit, t }: {
  kind: IncognitoMenuKind; open: boolean; onOpenChange: (value: boolean) => void;
  add: (incognito: boolean) => void; exit: () => void; t: MarketText;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const creating = kind === 'new';
  const label = t(creating ? 'market.browserNewTab' : 'market.browserIncognito');
  const items = creating ? [
    { key: 'regular', label: t('market.browserNewRegularTab') },
    { key: 'private', label: t('market.browserNewIncognitoTab') },
  ] : [{ key: 'exit', label: t('market.browserExitIncognito') }];
  return <Dropdown trigger={['click']} placement={creating ? 'bottomLeft' : 'bottomRight'}
    overlayClassName="pm-browser-tab-menu" open={open} onOpenChange={onOpenChange} autoFocus
    menu={{ 'aria-label': label, items, onClick: ({ key }) => {
      if (key === 'exit') exit(); else add(key === 'private');
    }, onKeyDown: event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onOpenChange(false);
      trigger.current?.focus();
    } }}>
    <button ref={trigger} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open}
      className={creating ? undefined : 'browser-incognito-badge'} title={creating ? label : undefined}>
      {creating ? <Plus size={17} /> : <><IncognitoIcon aria-hidden size="1.2em" />{label}</>}
    </button>
  </Dropdown>;
}
