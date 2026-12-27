import { t } from '../../localization/browserClient';
import { entriesFor, Feedback, SyncFrame, type SyncProps } from './common';
import { RepositoryManager } from './RepositoryManager';
import { Setup } from './Settings';
import { TransferDialog } from './TransferDialog';
import './sync.less';

export default function SyncDialogs(props: SyncProps) {
  const { mode } = props.dialog;
  if (mode === 'setup') return <Setup {...props} />;
  if (props.dialog.root && !entriesFor(props.panel).some(entry =>
    entry.available && entry.root === props.dialog.root)) {
    return <SyncFrame host={props} title={t('client.gitSync.manage')}>
      <Feedback error="client.gitSync.unavailableRepo" />
    </SyncFrame>;
  }
  if (mode === 'push' || mode === 'pull' || mode === 'update' || mode === 'fetch' || mode === 'commitPush') {
    return <TransferDialog {...props} mode={mode} />;
  }
  return <RepositoryManager {...props} />;
}
