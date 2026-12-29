import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Button, ConfigProvider, Spin, theme } from 'antd';
import { ChevronLeft, Cloud, Inbox as InboxIcon, Plus, RefreshCw, Webhook } from 'lucide-react';
import { t, useLanguage } from '../localization/browserClient';
import { badgeCount, OPEN_INBOX } from './pending';
import { useChatSurfaceTheme } from '../remote-chat/views/useChatSurfaceTheme';
import { Center, Problem } from './Common';
import { Dialogs } from './Dialogs';
import { Inbox } from './Inbox';
import { Integrations } from './Integrations';
import { PreviewLink } from './MessageBody';
import { type WebhookApi } from './protocol';
import type { Compose, OpenInboxThread } from './reference';
import { useWebhooks, type Manager } from './useWebhooks';
import styles from './webhooks.module.less';

export interface WebhookProps {
  client?: WebhookApi;
  preferredHost?: string;
  login?: () => void;
  onOpenThread: OpenInboxThread;
  onBack: () => void;
}

interface Props extends WebhookProps {
  compose: Compose;
  active?: boolean;
  mobile?: boolean;
  preview: { open: (url: string) => void; visible?: boolean; window?: ReactNode };
}

export const MOBILE_BACK = 'remoteai:webhook-back';

function Header({ manager, mobileBack }: { manager?: Manager; mobileBack?: () => void }) {
  const refresh = t('client.webhooks.refresh');
  return <header className={styles.header}>
    {mobileBack ? <Button type="text"
      aria-label={t(manager?.selected ? 'client.webhooks.back' : 'client.discovery.back')}
      icon={<ChevronLeft size="1.65em" />} onClick={mobileBack} /> : <Webhook className={styles.logo} size="1.5em" />}
    <h1>{t('client.webhooks.title')}</h1>
    {!mobileBack && manager?.snapshot && <span className={styles.connection}>
      <Cloud size="1.25em" />{t('client.webhooks.shared')}
    </span>}
    {manager && <Button type={mobileBack ? 'text' : 'default'} className={styles.refresh}
      aria-label={refresh} title={refresh} loading={manager.loading}
      icon={<RefreshCw size={mobileBack ? '1.35em' : '1.1em'} />} onClick={() => void manager.refresh()} />}
  </header>;
}

function Navigation({ manager }: { manager: Manager }) {
  const pending = manager.snapshot?.messages.filter(item => !item.handled).length;
  const create = t('client.webhooks.create');
  return <div className={styles.nav}>
    <div className={styles.tabs}>
      <button type="button" aria-pressed={manager.tab === 'inbox'} onClick={() => manager.changeTab('inbox')}>
        <InboxIcon size="1.15em" />{t('client.webhooks.inbox')}{!!pending && <span>{badgeCount(pending)}</span>}
      </button>
      <button type="button" aria-pressed={manager.tab === 'hooks'} onClick={() => manager.changeTab('hooks')}>
        <Webhook size="1.15em" />{t('client.webhooks.manage')}
      </button>
    </div>
    <Button type="primary" aria-label={create} title={create} icon={<Plus size="1.2em" />} disabled={manager.busy}
      onClick={() => manager.open({ kind: 'create' })}><span className={styles.createLabel}>{create}</span></Button>
  </div>;
}

function Content({ manager }: { manager: Manager }) {
  const { snapshot, problem, loading, tab } = manager;
  if (!snapshot) return <div className={styles.loading} role="status">
    {loading && <Spin />}<Problem issue={problem} />
  </div>;
  if (!snapshot.hooks.length && !snapshot.messages.length) return <Center icon={<Webhook />}
    title={t('client.webhooks.intro')}>
    <p>{t('client.webhooks.introBody')}</p>
    <Button type="primary" icon={<Plus size="1.2em" />} onClick={() => manager.open({ kind: 'create' })}>
      {t('client.webhooks.create')}
    </Button>
  </Center>;
  return <>
    {(!manager.mobile || !manager.selected) && <Navigation manager={manager} />}
    {!manager.dialog && <Problem issue={manager.error ?? problem} />}
    {tab === 'inbox' ? <Inbox messages={snapshot.messages} manager={manager} />
      : <Integrations hooks={snapshot.hooks} manager={manager} />}
  </>;
}

function Connected({ client, preview, mobile, active = true, onOpenThread, compose, onBack, preferredHost, palette }:
  Props & { client: WebhookApi; palette: CSSProperties }) {
  const manager = useWebhooks(client, { openThread: onOpenThread, compose }, mobile, active);
  const { dialog, selected, select, changeTab, busy, open } = manager;
  const goBack = () => {
    if (manager.batch) manager.setBatch(undefined);
    else if (selected) select(undefined);
    else onBack();
  };
  useEffect(() => {
    if (dialog || !active) return;
    const showInbox = () => changeTab('inbox');
    window.addEventListener(OPEN_INBOX, showInbox);
    return () => window.removeEventListener(OPEN_INBOX, showInbox);
  }, [active, dialog, changeTab]);
  useEffect(() => {
    if (!mobile || !active) return;
    const back = () => {
      if (document.querySelector('.ant-select-open')) {
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        return;
      }
      if (busy || dialog?.kind === 'issued') return;
      if (dialog) open();
      else goBack();
    };
    window.addEventListener(MOBILE_BACK, back);
    return () => window.removeEventListener(MOBILE_BACK, back);
  }, [active, mobile, busy, dialog, open, goBack]);
  useEffect(() => {
    if (dialog || preview.visible || !active) return;
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented
        || (event.target as Element)?.closest?.('input:not([type=checkbox]):not([type=radio])')) return;
      goBack();
    };
    document.addEventListener('keydown', back);
    return () => document.removeEventListener('keydown', back);
  }, [active, dialog, preview.visible, goBack]);

  return <>
    <Header manager={manager} mobileBack={mobile ? goBack : undefined} />
    <PreviewLink.Provider value={preview.open}><Content manager={manager} /></PreviewLink.Provider>
    {preview.window}
    <Dialogs preferredHost={preferredHost} palette={palette} manager={manager} />
  </>;
}

function View(props: Props) {
  const { client, mobile, login, onBack } = props;
  useLanguage();
  const { token } = theme.useToken();
  const surface = useChatSurfaceTheme();
  const palette = {
    ...surface, '--wh-size': token.fontSize + 'px', '--wh-heading': token.fontSizeHeading5 + 'px',
    '--wh-secondary': token.fontSizeSM + 'px', '--wh-muted': token.colorTextSecondary,
    '--wh-warning': token.colorWarningText,
    '--wh-radius': token.borderRadiusLG + 'px',
  } as CSSProperties;
  return <section className={styles.page} data-mobile={mobile} aria-label={t('client.webhooks.title')} style={palette}>
    {client ? <Connected {...props} client={client} palette={palette} /> : <>
      <Header mobileBack={mobile ? onBack : undefined} />
      <Center icon={<Webhook />} title={t('client.webhooks.signIn')}>
        {login && <Button type="primary" onClick={login}>{t('client.webhooks.login')}</Button>}
      </Center>
    </>}
  </section>;
}

export function WebhookView(props: Props) {
  return <ConfigProvider theme={props.mobile ? { token: { controlHeight: 40 } } : undefined}
    button={props.mobile ? { autoInsertSpace: false } : undefined}
    modal={props.mobile ? { className: styles.phoneDialog } : undefined}>
    <View {...props} />
  </ConfigProvider>;
}
