import { Button, Checkbox, Input, Modal, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import type { CommitOptions as Options } from '../../remote-chat/gitExtras/staging';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { useGitTheme } from '../views/gitTheme';
import { fileGroups } from './model';

export function CommitOptions({ panel, close }: { panel: RemoteGit; close: () => void }) {
  const theme = useGitTheme();
  const [settings, setSettings] = useState(panel.commitOptions);
  const [draft, setDraft] = useState(panel.message);
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState('');
  const selected = fileGroups(panel, panel.commitSnapshot().files);
  const entry = selected[0]?.entry;
  const root = entry?.root ?? panel.changes?.root ?? panel.cwd;
  const canAmend = selected.length < 2 && !(entry?.path && !entry.independent);
  const client = panel.client.staging;
  useEffect(() => {
    if (!client) return;
    let valid = true;
    setOptions(undefined); setError('');
    client(root, { action: 'options' }).then(result => {
      if (result.kind !== 'options') throw new Error('client.gitStaging.unavailable');
      if (valid) setOptions(result);
    }).catch(reason => { if (valid) setError(displayError(reason)); });
    return () => { valid = false; };
  }, [client, root]);
  const author = settings.author?.trim() || undefined;
  const invalid = author && !/^[^<>\r\n]+\s*<[^<>\s@]+@[^<>\s@]+>$/.test(author);
  const save = () => {
    panel.setCommitOptions({ author, amend: !!settings.amend, sign: !!settings.sign, signOff: !!settings.signOff });
    if (!panel.autoMessage) panel.setMessage(draft);
    close();
  };
  return <Modal open centered style={theme} className="git-tools-modal git-commit-options"
    title={t('client.gitStaging.options')} width={540} okText={t('client.projectBrowser.save')}
    cancelText={t('client.accounts.cancel')} onCancel={close} onOk={save}
    okButtonProps={{ 'aria-label': t('client.projectBrowser.save'),
      disabled: !!invalid || panel.busy || (!canAmend && settings.amend) }}>
    <div className="git-tools-stack">
      {!options && !error && <Spin />}
      {error && <p role="alert" className="git-tools-message git-tools-danger">{error}</p>}
      <Checkbox checked={!!settings.amend}
        disabled={!settings.amend && (!canAmend || !options?.messages.length)}
        onChange={event => {
          const amend = event.target.checked;
          setSettings({ ...settings, amend });
          if (!panel.autoMessage && amend && !draft && options?.messages.length) {
            setDraft(options.messages[0].slice(0, 4000));
          }
        }}>{t('client.gitStaging.amend')}</Checkbox>
      {settings.amend && <div className="git-tools-message git-tools-danger">
        {t(canAmend ? 'client.gitStaging.amendWarning' : 'client.gitStaging.amendOne')}</div>}
      <label className="git-tools-stack">{t('client.gitStaging.author')}
        <Input placeholder={options?.author || t('client.gitStaging.authorPlaceholder')} status={invalid ? 'error' : ''}
          maxLength={256} value={settings.author ?? ''} aria-label={t('client.gitStaging.author')}
          onChange={event => setSettings({ ...settings, author: event.target.value })} />
      </label>
      {invalid && <p role="alert" className="git-tools-message git-tools-danger">
        {t('client.gitStaging.invalidAuthor')}</p>}
      <Checkbox checked={!!settings.signOff}
        onChange={event => setSettings({ ...settings, signOff: event.target.checked })}>
        {t('client.gitStaging.signOff')}</Checkbox>
      <Checkbox checked={!!settings.sign || options?.signed} disabled={options?.signed}
        onChange={event => setSettings({ ...settings, sign: event.target.checked })}>
        {t('client.gitStaging.sign')}</Checkbox>
      {!panel.autoMessage && <>
        <Input.TextArea rows={3} value={draft} maxLength={4000} aria-label={t('client.gitStaging.draft')}
          onChange={event => setDraft(event.target.value)} />
        {options?.template && <Button onClick={() => setDraft(options.template)}>
          {t('client.gitStaging.useTemplate')}</Button>}
        {!!options?.messages.length && <>
          <strong>{t('client.gitStaging.recent')}</strong>
          <div className="git-tools-scroll git-commit-choices">
            {options.messages.map((message, index) => <Button key={index} type="text"
              onClick={() => setDraft(message.slice(0, 4000))}>{message.split('\n', 1)[0]}</Button>)}
          </div>
        </>}
      </>}
    </div>
  </Modal>;
}
