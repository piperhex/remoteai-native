import { Checkbox, Popover } from 'antd';
import { GitIcon } from './GitIcon';
import { useState, type RefObject } from 'react';
import { t } from '../../localization/browserClient';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { CommitDefaults } from '../staging/useCommitDefaults';
import { useGitTheme } from './gitTheme';

interface MessageTools {
  panel: RemoteGit;
  defaults: CommitDefaults;
  editor: RefObject<HTMLTextAreaElement>;
  disabled: boolean;
}

function RecentMessages({ panel, defaults, editor, disabled }: MessageTools) {
  const style = useGitTheme();
  const [open, setOpen] = useState(false);
  const messages = defaults.options?.messages ?? [];
  const label = t('client.gitStaging.recent');
  const choose = (message: string) => {
    panel.setMessage(message.slice(0, 4000));
    setOpen(false);
    editor.current?.focus();
  };
  return <Popover trigger="click" arrow={false} placement="topLeft" open={open} onOpenChange={setOpen}
    content={<div className="git-recent-messages" style={style}>
      <strong>{label}</strong>
      <div className="git-recent-list">
        {messages.map((message, index) => <button key={index} type="button"
          disabled={disabled || panel.autoMessage} onClick={() => choose(message)}>
          {message.split('\n', 1)[0]}
        </button>)}
      </div>
    </div>}>
    <button type="button" className="git-icon" aria-label={label} aria-expanded={open}
      disabled={disabled || panel.autoMessage || !messages.length} title={label}><GitIcon name="recent" /></button>
  </Popover>;
}

function PreviousCommit({ panel, defaults, disabled }: MessageTools) {
  const [open, setOpen] = useState(false);
  const { head, options, root } = defaults;
  const label = t('client.gitStaging.lastCommit');
  const showCommit = () => {
    setOpen(false);
    panel.timeline.clear();
    panel.setTab('history');
    if (root !== panel.historyRepository && panel.changes?.repositories?.length) {
      void panel.selectHistoryRepository(root);
      return;
    }
    const commit = panel.commits.find(item => item.hash === head);
    if (commit) panel.setDetail({ kind: 'files', commit });
    else if (head && panel.timeline.available) void panel.timeline.jump(head);
  };
  return <Popover trigger="click" arrow={false} placement="topLeft" open={open} onOpenChange={setOpen}
    content={<div className="git-last-commit" style={useGitTheme()}>
      <strong>{label} <code>{head?.slice(0, 8)}</code></strong>
      <p>{options?.messages[0]}</p>
      <button type="button" disabled={disabled} onClick={showCommit}>{t('client.gitStaging.goToCommit')}</button>
    </div>}>
    <button type="button" className="git-icon git-amend-dropdown" disabled={disabled || !options?.messages.length}
      aria-label={label} aria-expanded={open} title={label}><GitIcon name="down" /></button>
  </Popover>;
}

function Amend(props: MessageTools) {
  const { panel, defaults, disabled, editor } = props;
  const checked = !!panel.commitOptions.amend;
  const previous = defaults.options?.messages[0];
  const label = t('client.gitStaging.amend');
  const change = (value: boolean) => {
    panel.setAmend(value, previous);
    if (value && !panel.autoMessage && !panel.message) requestAnimationFrame(() => editor.current?.select());
  };
  return <div className="git-amend">
    <Checkbox checked={checked} aria-label={label} title={label}
      disabled={disabled || (!checked && (!defaults.canAmend || !previous))}
      onChange={event => change(event.target.checked)}>
      <span className="git-amend-long">{label}</span>
      <span className="git-amend-short">{t('client.gitStaging.amendShort')}</span>
    </Checkbox>
    <PreviousCommit {...props} />
    <RecentMessages {...props} />
  </div>;
}

export function GitMessageOptions(props: MessageTools) {
  const { panel, disabled } = props;
  const generate = t('client.gitMessage.generateWithAi');
  const automatic = t('client.gitMessage.generateCommitMessageAutomatically');
  return <div className="git-message-bar">
    {panel.stagingAvailable && <Amend {...props} />}
    <div className="git-message-options">
      <button type="button" className="git-generate-message" aria-label={generate} title={generate}
        disabled={disabled || !panel.canGenerateMessage} aria-busy={panel.generatingMessage}
        onClick={() => void panel.generateMessage()}>
        {panel.generatingMessage
          ? <GitIcon name="loading" className="git-message-spinner" /> : <GitIcon name="generate" />}
        <span>{t('client.gitStaging.generate')}</span>
      </button>
      <Checkbox checked={panel.autoMessage} aria-label={automatic} title={automatic}
        disabled={disabled || panel.settingsBusy}
        onChange={event => void panel.setAutoMessage(event.target.checked)}>
        {t('client.gitStaging.auto')}
      </Checkbox>
    </div>
  </div>;
}
