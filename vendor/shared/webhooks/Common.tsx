import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button } from 'antd';
import { Check, Copy, ChevronLeft, TriangleAlert } from 'lucide-react';
import { copyText } from '../clipboard';
import { getLocale, t } from '../localization/browserClient';
import type { MessageKey } from '../localization/messages';
import styles from './webhooks.module.less';

export const WebhookClipboard = createContext<(text: string) => Promise<void>>(copyText);

export function formatTime(value: string) {
  return new Date(value).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

export function CopyButton({ value, label, compact }: { value: string; label: string; compact?: boolean }) {
  const copy = useContext(WebhookClipboard);
  const [feedback, setFeedback] = useState<{ value: string; status: 'done' | 'failed' }>();
  // The operation or destination can change while a clipboard write is still pending.
  const status = feedback?.value === value ? feedback.status : undefined;
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const Icon = status === 'done' ? Check : Copy;
  const name = status === 'done' ? t('client.webhooks.copied') : label;
  return <>
    <Button type={compact ? 'text' : 'default'} title={name} aria-label={name}
      icon={<Icon size="1.15em" />} onClick={() => {
        void copy(value).then(
          () => setFeedback({ value, status: 'done' }),
          () => setFeedback({ value, status: 'failed' }),
        );
      }}>{!compact && name}</Button>
    {status === 'failed' && <Problem issue="client.webhooks.copyFailed" />}
  </>;
}

export function CopyValue({ value, label, action }: { value: string; label: string; action: string }) {
  return <div className={styles.field}>
    <strong>{label}</strong>
    <div className={styles.copy}>
      <code>{value}</code><CopyButton value={value} label={action} compact />
    </div>
  </div>;
}

export function AddressField({ address }: { address?: string }) {
  const label = t('client.webhooks.address');
  if (address) return <CopyValue value={address} label={label} action={t('client.webhooks.copyAddress')} />;
  return <div className={styles.field}>
    <strong>{label}</strong>
    <span className={styles.hint} role="status">{t('client.accounts.unavailable')}</span>
  </div>;
}

export function Problem({ issue }: { issue?: MessageKey }) {
  if (!issue) return null;
  return <div className={styles.problem} role="alert"><TriangleAlert size="1.2em" />{t(issue)}</div>;
}

export function Center({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className={styles.center}>
    <div className={styles.symbol}>{icon}</div>
    <h2>{title}</h2>
    {children}
  </div>;
}

export function Back({ onBack }: { onBack: () => void }) {
  return <Button type="text" className={styles.backList} icon={<ChevronLeft size="1.2em" />} onClick={onBack}>
    {t('client.webhooks.back')}
  </Button>;
}
