import { useCallback, useEffect, useRef, useState } from 'react';
import { Dropdown, theme } from 'antd';
import { ChevronDown, MonitorSmartphone } from 'lucide-react';
import type { MarketText } from '../provider-market/i18n';
import type { BrowserAgentCatalog, BrowserClient } from './automation';

export function BrowserAgentSetting({ client, reload, t }: { client: BrowserClient; reload: () => void; t: MarketText }) {
  const { token } = theme.useToken();
  const [catalog, setCatalog] = useState<BrowserAgentCatalog>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const requestId = useRef(0);
  const lifetime = useRef(0);
  const changing = useRef(false);
  const request = useCallback(async (options: { selected?: string; cached?: true } = {}) => {
    const id = ++requestId.current;
    setFailed(false);
    try {
      const reply = await client.request({ threadId: 'browser-settings', command: { action: 'userAgents', ...options } });
      if (!reply.userAgents) throw new Error('Missing User-Agent profiles');
      if (id === requestId.current) setCatalog(reply.userAgents);
      return !!reply.userAgents;
    } catch { if (id === requestId.current) setFailed(true); return false; }
  }, [client]);
  useEffect(() => {
    const generation = ++lifetime.current;
    changing.current = false; setCatalog(undefined); setSaving(false); setOpen(false);
    const subscription = client.subscribe(event => {
      if (generation === lifetime.current && event.type === 'profileChanged') void request({ cached: true });
    }).catch(() => undefined);
    void subscription.then(() => { if (generation === lifetime.current) void request(); });
    return () => {
      lifetime.current++; requestId.current++;
      void subscription.then(unsubscribe => unsubscribe?.());
    };
  }, [client, request]);
  const options = [{ key: 'system', label: t('market.browserAgentSystem') },
    { key: 'chrome', label: t('market.browserAgentChrome') },
    ...(catalog?.profiles.map(p => ({ key: p.id, label: p.name })) ?? [])];
  const choose = async (id: string) => {
    if (changing.current || !catalog) return;
    if (id === catalog.selected) { setOpen(false); return; }
    changing.current = true; setSaving(true);
    const generation = lifetime.current;
    const saved = await request({ selected: id });
    if (lifetime.current !== generation) return;
    changing.current = false; setSaving(false);
    if (saved) { setOpen(false); reload(); }
  };
  const showStatus = failed || catalog?.offline;
  return <Dropdown trigger={['click']} placement="bottomRight" open={open} destroyOnHidden
    onOpenChange={(next, { source }) => { if (source === 'trigger') setOpen(next); }}
    getPopupContainer={trigger => trigger.parentElement!} overlayClassName="browser-search-dropdown"
    menu={{ selectable: true, autoFocus: true, selectedKeys: catalog ? [catalog.selected] : [],
      items: options.map(option => ({ ...option, disabled: !catalog || saving })),
      onClick: ({ key }) => void choose(key) }}
    popupRender={menu => <div className="browser-agent-dropdown" style={{
      background: token.colorBgElevated, borderRadius: token.borderRadiusLG, boxShadow: token.boxShadowSecondary,
    }}>
      {menu}
      {showStatus && <div className="browser-agent-status" role="status"
        style={{ color: failed ? token.colorError : token.colorTextSecondary }}>
        {t(failed ? 'market.browserFailed' : 'market.browserAgentOffline')}
      </div>}
    </div>}>
    <button type="button" className="browser-settings-action browser-search-trigger" aria-haspopup="menu"
      aria-expanded={open} disabled={!catalog && !failed} title={t('market.browserAgentHelp')}>
      <MonitorSmartphone size="1.25em" /><span>{t('market.browserAgentProfile')}</span>
      <span className="browser-search-value">{options.find(item => item.key === catalog?.selected)?.label}</span>
      <ChevronDown size="1em" />
    </button>
  </Dropdown>;
}
