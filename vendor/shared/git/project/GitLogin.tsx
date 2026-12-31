import { Button, Checkbox, Input, theme } from 'antd';
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { CheckCircle2, ExternalLink, FolderOpen, KeyRound, ShieldCheck } from 'lucide-react';
import { uiText as t, displayText } from '../../localization/uiText';
import { hostOf, toggleLogin, type GitForm } from '../../remote-chat/gitExtras/projectForm';
import type { useGitProjectJob } from '../../remote-chat/gitExtras/useGitProjectJob';
import { ProjectStatus, useProjectActivity } from './ProjectStatus';
import styles from './GitProject.module.less';

export function useProjectTheme() {
  const { token } = theme.useToken();
  return {
    '--git-muted': token.colorTextSecondary, '--git-fill': token.colorFillQuaternary,
    '--git-line': token.colorSplit, '--git-hover': token.colorFillTertiary,
    '--git-primary': token.colorPrimary, '--git-select': token.colorPrimaryBg,
    '--git-error': token.colorError, '--git-success': token.colorSuccessText,
    '--git-surface': token.colorBgElevated, '--git-ink': token.colorText,
  } as CSSProperties;
}

interface LoginProps {
  form: GitForm;
  change: (value: Partial<GitForm>) => void;
  chooseKey?: () => void;
  hideRemember?: boolean;
}

export function Remember({ form, change }: LoginProps) {
  return <Checkbox checked={form.remember} onChange={event => change({ remember: event.target.checked })}>
    {t('client.gitProject.remember')}</Checkbox>;
}

export function GitLogin({ form, change, chooseKey, hideRemember }: LoginProps) {
  const https = form.url.trim().startsWith('https://');
  const explicit = form.method === 'explicit';
  const method = https ? 'client.gitProject.tokenMethod' : 'client.gitProject.sshMethod';
  return <div className={styles.login}>
    <div className={styles.between}>
      <span className={styles.inline}><KeyRound size={15} aria-hidden />
        {t(explicit ? method : 'client.gitProject.system')}</span>
      <Button type="link" size="small" disabled={!hostOf(form.url)} onClick={() => change(toggleLogin(form))}>
        {t(explicit ? 'client.gitProject.system' : 'client.gitProject.signIn')}</Button>
    </div>
    {explicit && <>
      {https ? <div className={styles.credentials}>
        <label className={styles.field}>{t('client.gitProject.username')}
          <Input autoComplete="off" spellCheck={false} value={form.username} maxLength={256}
            onChange={event => change({ username: event.target.value })} />
        </label>
        <label className={styles.field}>{t('client.gitProject.secret')}
          <Input.Password autoComplete="new-password" value={form.secret} maxLength={8192}
            aria-label={t('client.gitProject.secret')} onChange={event => change({ secret: event.target.value })} />
        </label>
      </div> : <>
        <label className={styles.field}>{t('client.gitProject.keyPath')}
          <Input autoComplete="off" value={form.keyPath} spellCheck={false} maxLength={4096}
            aria-label={t('client.gitProject.keyPath')} placeholder="~/.ssh/id_ed25519"
            onChange={event => change({ keyPath: event.target.value })} suffix={chooseKey &&
              <Button type="text" size="small" aria-label={t('client.gitProject.sshMethod')} onClick={chooseKey}
                icon={<FolderOpen size={16} />} />} />
          <small>{t('client.gitProject.keyHint')}</small>
        </label>
        <label className={styles.field}>{t('client.gitProject.passphrase')}
          <Input.Password autoComplete="new-password" value={form.secret} maxLength={8192}
            aria-label={t('client.gitProject.passphrase')} onChange={event => change({ secret: event.target.value })} />
        </label>
      </>}
      {https && <small>{t('client.gitProject.tokenHint')}</small>}
      {!hideRemember && <Remember form={form} change={change} />}
    </>}
  </div>;
}

type Job = ReturnType<typeof useGitProjectJob>;

type FeedbackProps = { job: Job; url: string; verified?: boolean; authorize?: () => void; footerTrust?: boolean };
export function GitFeedback({ job, url, verified, authorize, footerTrust }: FeedbackProps) {
  const { running, trust, error } = job;
  const managed = useProjectActivity(job);
  const result = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (managed && !running) result.current?.scrollIntoView({ block: 'nearest' });
  }, [managed, running, trust, error, verified]);
  if (managed && running) return null;
  const device = running?.progress.code && !running.cancelling && !running.interruption;
  if (device && authorize) return <div role="status" className={styles.device}>
    <span>{t(running.manual ? 'client.gitProject.githubLogin' : 'client.gitProject.deviceHint')}</span>
    <code>{running.progress.code}</code>
    <Button type="link" icon={<ExternalLink size={15} />} onClick={authorize}>
      {t('client.gitProject.authorize')}</Button>
  </div>;
  if (running) return <ProjectStatus running={running} />;
  if (trust) return <div className={styles.login} role="alert" ref={result}>
    <strong className={styles.inline}><ShieldCheck size={16} />{t('client.gitProject.trustTitle')}</strong>
    <span>{t('client.gitProject.trustHint', { host: hostOf(url) })}</span>
    <code>{trust}</code>
    {!footerTrust && <div className={styles.inline}>
      <Button onClick={job.clear}>{t('client.accounts.cancel')}</Button>
      <Button type="primary" onClick={job.confirm}>{t('client.gitProject.trust')}</Button>
    </div>}
  </div>;
  if (error) return <div ref={result} role="alert" className={job.cancelled ? styles.muted : styles.error}>
    {displayText(error)}</div>;
  return verified ? <div role="status" className={styles.success} ref={result}><CheckCircle2 size={16} />
    {t('client.gitProject.success')}</div> : null;
}
