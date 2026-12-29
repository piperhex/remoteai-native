import { useState } from 'react';
import { Button, Popconfirm } from 'antd';
import { uiText as t } from '../../localization/uiText';
import { connection, hostOf, initialForm, type GitForm } from '../../remote-chat/gitExtras/projectForm';
import type { SyncClient, SyncRemote } from '../../remote-chat/gitExtras/sync';
import { useGitProjectJob } from '../../remote-chat/gitExtras/useGitProjectJob';
import { GitFeedback, GitLogin, useProjectTheme } from './GitLogin';
import styles from './GitProject.module.less';

interface Props {
  root: string;
  remote: SyncRemote;
  sync: SyncClient;
  close: () => void;
}

export function RepositoryLogin({ root, remote, sync, close }: Props) {
  const { name, url } = remote;
  const [form, setForm] = useState<GitForm>(() => ({
    ...initialForm(), url, method: 'explicit', username: hostOf(url) === 'github.com' ? 'x-access-token' : '',
  }));
  const [result, setResult] = useState<'saved' | 'forgotten' | 'verified'>();
  const style = useProjectTheme();
  const job = useGitProjectJob(sync, (reply, task) => {
    if (reply.kind !== 'verified') return;
    if (task.kind === 'test' && !task.saveFor) { setResult('verified'); return; }
    setResult(task.kind === 'forget' ? 'forgotten' : 'saved');
    setForm(previous => ({ ...previous, secret: '' }));
  });
  const change = (patch: Partial<GitForm>) => {
    job.clear();
    setResult(undefined);
    setForm(previous => ({ ...previous, ...patch }));
  };
  const input = connection(form);
  const test = (save: boolean) => {
    if (!input || job.busy) return;
    setResult(undefined);
    job.start(root, { kind: 'test', connection: input, ...(save && { saveFor: name }) });
  };
  const forget = () => {
    setResult(undefined);
    job.start(root, { kind: 'forget', remote: name, url });
  };
  return <section style={style} className={styles.manage}>
    <strong>{name}</strong>
    <span className="git-sync-path">{url}</span>
    <fieldset disabled={job.busy || !!job.trust}>
      <GitLogin form={form} change={change} hideRemember />
      <div className={styles.between}>
        <div className={styles.inline}>
          <Button disabled={!input} onClick={() => test(false)}>{t('client.gitProject.test')}</Button>
          {form.method === 'explicit' && <Button type="primary" disabled={!input} onClick={() => test(true)}>
            {t('client.gitProject.save')}</Button>}
        </div>
        <Popconfirm title={t('client.gitProject.forget')} overlayStyle={{ maxWidth: 400 }}
          okText={t('client.gitProject.forget')} cancelText={t('client.accounts.cancel')} onConfirm={forget}>
          <Button type="link" danger>{t('client.gitProject.forget')}</Button>
        </Popconfirm>
      </div>
    </fieldset>
    <GitFeedback job={job} url={url} verified={result === 'verified'} />
    {(result === 'saved' || result === 'forgotten') && <span role="status" className={styles.success}>
      {t(result === 'saved' ? 'client.gitProject.saved' : 'client.gitProject.forgotten')}</span>}
    {!job.trust && <div><Button disabled={job.running?.cancelling} onClick={job.busy ? job.cancel : close}>
      {t(job.busy ? 'client.accounts.cancel' : 'client.app.goBackOneLevel')}</Button></div>}
  </section>;
}
