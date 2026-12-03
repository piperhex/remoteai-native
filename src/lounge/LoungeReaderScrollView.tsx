import type { ReactNode } from 'react';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t } from '../i18n';
import { createLoungeStyles } from './theme';

export function LoungeReaderScrollView({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <IndicatorScrollView label={t('client.lounge.groupReadersTitle')} thumbColor={styles.thumb.color}>
    {children}
  </IndicatorScrollView>;
}

const useStyles = createLoungeStyles(color => ({ thumb: { color: color('#838892', 'muted') } }));
