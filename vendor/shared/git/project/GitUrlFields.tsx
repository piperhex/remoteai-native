import { Button, Checkbox, Input } from 'antd';
import { uiText as t } from '../../localization/uiText';
import type { GitProjectModel } from '../../remote-chat/gitExtras/useGitProject';
import { GitLogin } from './GitLogin';
import styles from './GitProject.module.less';

type Fields = { model: GitProjectModel; chooseKey?: () => void };

export function UrlFields({ model, chooseKey }: Fields) {
  return <>
    <div className={styles.field}><label htmlFor="git-project-url">{t('client.gitSync.remoteUrl')}</label>
      <div className={styles.row}>
        <Input id="git-project-url" aria-label={t('client.gitSync.remoteUrl')} autoComplete="off" spellCheck={false} maxLength={2048}
          placeholder="https://github.com/owner/repo.git" value={model.form.url} autoFocus
          status={model.invalid ? 'error' : undefined} aria-invalid={model.invalid}
          onChange={event => model.changeUrl(event.target.value)} />
        <Button onClick={model.test} disabled={!model.canTest}>{t('client.gitProject.test')}</Button>
      </div>
      {model.invalid && <span role="alert" className={styles.error}>{t('client.gitSync.invalidUrl')}</span>}
    </div>
    <GitLogin form={model.form} change={model.change} chooseKey={chooseKey} />
  </>;
}

export function CloneOptions({ model }: Fields) {
  const { form, change } = model;
  return <div className={styles.options}>
    <Checkbox checked={form.shallow} onChange={event => change({ shallow: event.target.checked })}>
      {t('client.gitSync.shallow')}</Checkbox>
    {form.shallow && <Input className={styles.depth} type="number" value={form.depth}
      min={1} max={1_000_000} aria-label={t('client.gitSync.depth')}
      onChange={event => change({ depth: event.target.value })} />}
    <Checkbox checked={form.recursive} onChange={event => change({ recursive: event.target.checked })}>
      {t('client.gitSync.recursive')}</Checkbox>
  </div>;
}
