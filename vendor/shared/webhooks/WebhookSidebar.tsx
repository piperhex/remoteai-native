import type { ReactNode } from 'react';
import { ResizableSidebar } from '../layout/ResizableSidebar';
import type { SidebarSizing } from '../layout/useSidebarResize';
import { t } from '../localization/browserClient';
import styles from './webhooks.module.less';

const sizing: SidebarSizing = {
  storageKey: 'codex-switch:webhooks-sidebar-width',
  minimum: 240,
  minimumContent: 380,
  defaultWidth: available => Math.max(260, Math.min(380, available * 0.3)),
};

export function WebhookSidebar({ children, mobile }: { children: ReactNode; mobile?: boolean }) {
  if (mobile) return <div className={styles.sidebar}>{children}</div>;
  return <ResizableSidebar className={styles.sidebar} layoutSelector={'.' + styles.split}
    sizing={sizing} resizeLabel={t('client.mindMap.resize')}>
    {children}
  </ResizableSidebar>;
}
