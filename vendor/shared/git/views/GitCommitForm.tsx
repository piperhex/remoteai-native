import { Button, Checkbox } from 'antd';
import { Eye, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { CommitOptions } from '../staging/CommitOptions';
import { CommitPreview, type PreviewMode } from '../staging/CommitPreview';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { t } from '../../localization/browserClient';

export function GitCommitForm({ panel }: { panel: RemoteGit }) {
  const count = Object.keys(panel.selected).length;
  const [dialog, setDialog] = useState<PreviewMode | 'options' | null>(null);
  const close = () => setDialog(null);
  const submit = (push: boolean) => {
    close();
    if (push && panel.syncClient && panel.repository?.syncVersion === 1) panel.requestSync('commitPush');
    else void panel.commit({ push });
  };
  const review = (push: boolean) => {
    if (panel.stagingAvailable) setDialog(push ? 'push' : 'commit');
    else submit(push);
  };
  const modified = Object.values(panel.commitOptions).some(Boolean);
  return <div className="git-commit-form">
    {panel.stagingAvailable && <div className="git-submit-options">
      <Button size="small" type="text" icon={<Eye size={15} />} disabled={!panel.canGenerateMessage}
        onClick={() => setDialog('preview')}>{t('client.gitStaging.preview')}</Button>
      <Button size="small" type="text" icon={<Settings2 size={15} />} data-modified={modified}
        title={t('client.gitStaging.options')} aria-label={t('client.gitStaging.options')}
        disabled={panel.busy} onClick={() => setDialog('options')}>{t('client.gitStaging.options')}</Button>
    </div>}
    {panel.mixedSelected && <p className="git-tools-message" role="note">
      {t(panel.stagingAvailable ? 'client.gitStaging.mixedHint' : 'client.gitStaging.upgradeMixed')}</p>}
    {panel.commitOptions.amend && <p className="git-tools-message">{t('client.gitStaging.amendWarning')}</p>}
    <textarea aria-label={t("client.git.commitMessage")} maxLength={4000} value={panel.message}
      placeholder={t(panel.autoMessage ? "client.gitMessage.generateAMessageFromSelectedFilesWhenCommitting" : "client.gitMessage.writeACommitMessageOrPressTabToGenerateWith")}
      disabled={panel.busy || panel.autoMessage} onChange={event => panel.setMessage(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (event.altKey ? panel.canCommitAndPush : panel.canCommit) review(event.altKey);
          return;
        }
        if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey
          || event.nativeEvent.isComposing || panel.message.trim() || !panel.canGenerateMessage) return;
        event.preventDefault();
        void panel.generateMessage();
      }} />
    <div className="git-message-options">
      <Checkbox checked={panel.autoMessage} disabled={panel.busy || panel.settingsBusy}
        onChange={event => void panel.setAutoMessage(event.target.checked)}>{t("client.gitMessage.generateCommitMessageAutomatically")}</Checkbox>
      {!panel.autoMessage && !panel.message.trim() && <button type="button" className="git-generate-message"
        disabled={!panel.canGenerateMessage} onClick={() => void panel.generateMessage()}>{t("client.gitMessage.generateWithAi")}</button>}
    </div>
    {panel.generatingMessage && <p role="status">{t("client.gitMessage.generatingCommitMessage")}</p>}
    <div className="git-commit-actions">
      <button type="button" className="git-submit" disabled={!panel.canCommit}
        onClick={() => review(false)}>{t("client.git.commitFiles", { count })}</button>
      <button type="button" className="git-submit" disabled={!panel.canCommitAndPush}
        onClick={() => review(true)}>{t("client.git.commitAndPush")}</button>
    </div>
    {dialog === 'options' && <CommitOptions panel={panel} close={close} />}
    {dialog && dialog !== 'options' && <CommitPreview panel={panel} mode={dialog} close={close} submit={submit} />}
  </div>;
}
