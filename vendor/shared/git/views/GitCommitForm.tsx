import { GitIcon } from './GitIcon';
import { useRef, useState } from 'react';
import { CommitOptions } from '../staging/CommitOptions';
import { CommitPreview, type PreviewMode } from '../staging/CommitPreview';
import type { CommitDefaults } from '../staging/useCommitDefaults';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { t } from '../../localization/browserClient';
import { GitMessageOptions } from './GitMessageOptions';
import { GitMessageResize } from './GitMessageResize';
import './gitCommit.less';

interface Props { panel: RemoteGit; defaults: CommitDefaults; active?: boolean; connected?: boolean }

function CommitActions({ panel, disabled, review, open }: {
  panel: RemoteGit; disabled: boolean;
  review: (push: boolean) => void; open: (mode: 'options' | 'preview') => void;
}) {
  const count = Object.keys(panel.selected).length;
  const amend = panel.commitOptions.amend;
  const modified = Object.values(panel.commitOptions).some(Boolean);
  const preview = t('client.gitStaging.preview');
  const options = t('client.gitStaging.options');
  const commit = amend ? t('client.gitStaging.amendCommit') : t('client.git.commitFiles', { count });
  const push = amend ? t('client.gitStaging.amendAndPush') : t('client.git.commitAndPush');
  return <div className="git-commit-actions">
    <div className="git-submit-buttons">
      <button type="button" className="git-submit" disabled={disabled || !panel.canCommit}
        title={commit} aria-label={commit} onClick={() => review(false)}>
        {amend ? commit : t('client.gitStaging.commit')}
      </button>
      <button type="button" className="git-submit" disabled={disabled || !panel.canCommitAndPush}
        title={push} aria-label={push} onClick={() => review(true)}>
        {amend ? push : t('client.gitStaging.pushButton')}
      </button>
    </div>
    {panel.stagingAvailable && <div className="git-submit-options">
      <button type="button" className="git-icon" title={preview} aria-label={preview}
        disabled={!panel.canGenerateMessage} onClick={() => open('preview')}><GitIcon name="eye" /></button>
      <button type="button" className="git-icon" data-modified={modified}
        title={options} aria-label={options} disabled={panel.busy} onClick={() => open('options')}>
        <GitIcon name="settings" />
      </button>
    </div>}
  </div>;
}

export function GitCommitForm({ panel, defaults, active = true, connected = true }: Props) {
  const [dialog, setDialog] = useState<PreviewMode | 'options' | null>(null);
  const [height, resize] = useState<number>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const disabled = panel.busy || !active || !connected;
  const invalidAmend = !!panel.commitOptions.amend && !defaults.canAmend;
  const close = () => setDialog(null);
  const submit = (push: boolean) => {
    close();
    if (push && panel.syncClient && panel.repository?.syncVersion === 1) panel.requestSync('commitPush');
    else void panel.commit({ push });
  };
  const review = (push: boolean) => {
    if (disabled || invalidAmend) return;
    if (panel.stagingAvailable) setDialog(push ? 'push' : 'commit');
    else submit(push);
  };
  return <div className="git-commit-form">
    <GitMessageResize editor={editor} resize={resize} />
    {panel.mixedSelected && <p role="note">
      {t(panel.stagingAvailable ? 'client.gitStaging.mixedHint' : 'client.gitStaging.upgradeMixed')}</p>}
    {panel.commitOptions.amend && <p role="note" className="git-amend-warning">
      {t(invalidAmend ? 'client.gitStaging.amendOne' : 'client.gitStaging.amendWarning')}</p>}
    <GitMessageOptions panel={panel} defaults={defaults} editor={editor} disabled={disabled} />
    <textarea ref={editor} aria-label={t('client.git.commitMessage')} style={{ height }} maxLength={4000}
      value={panel.message} placeholder={t(panel.autoMessage
        ? 'client.gitMessage.generateAMessageFromSelectedFilesWhenCommitting'
        : 'client.gitMessage.writeACommitMessageOrPressTabToGenerateWith')}
      disabled={panel.busy || panel.autoMessage} onChange={event => panel.setMessage(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          if (event.altKey ? panel.canCommitAndPush : panel.canCommit) review(event.altKey);
          return;
        }
        if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
          || panel.message.trim() || !panel.canGenerateMessage) return;
        event.preventDefault();
        void panel.generateMessage();
      }} />
    {panel.generatingMessage && <p role="status">{t('client.gitMessage.generatingCommitMessage')}</p>}
    <CommitActions panel={panel} disabled={disabled || invalidAmend} open={setDialog} review={review} />
    {dialog === 'options' && <CommitOptions panel={panel} defaults={defaults} close={close} />}
    {dialog && dialog !== 'options' && <CommitPreview panel={panel} mode={dialog} close={close} submit={submit} />}
  </div>;
}
