import { Spin } from 'antd';
import { createContext, useContext, useLayoutEffect, type KeyboardEvent } from 'react';
import { uiText as t } from '../../localization/uiText';
import { progressText } from '../../remote-chat/gitExtras/projectForm';
import type { useGitProjectJob } from '../../remote-chat/gitExtras/useGitProjectJob';
import styles from './GitProject.module.less';

type Job = ReturnType<typeof useGitProjectJob>;
type Running = NonNullable<Job['running']>;
export type ProjectActivity = Pick<Job, 'refresh' | 'cancel'> & { running: Running };

// Disabling the modal shortcut alone lets Escape bubble through its portal and hide the workspace drawer.
export function keepProjectOpen(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
}

/** A login may be nested in a long list of repositories. Keep its controls in the enclosing dialog footer. */
export const ProjectActivityContext = createContext<((value?: ProjectActivity) => void) | undefined>(undefined);

export function useProjectActivity({ running, cancel, refresh }: Job) {
  const report = useContext(ProjectActivityContext);
  useLayoutEffect(() => {
    if (!report || !running) return;
    report({ running, cancel, refresh });
    return () => report();
  }, [report, running, cancel, refresh]);
  return !!report;
}

export function ProjectStatus({ running }: { running: Running }) {
  if (running.interruption) return <div role="alert" className={styles.error}>{t(running.interruption)}</div>;
  return <div className={styles.inline} role="status"><Spin size="small" />
    {running.cancelling ? t('client.gitProject.stopping') : progressText(t, running.progress, running.action)}
  </div>;
}
