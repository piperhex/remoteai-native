import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text } from 'react-native';
import { AgentShareContext } from './AgentShare';
import { ShareSheet, type ShareLounge } from './ShareSheet';
import { useIncomingInbox } from './useIncomingInbox';
import { displayError, t } from '../i18n';
import { Toast } from '../components/AppToast';
import { useLoungeStyles } from '../lounge/styles';
import { ImagePolicyError } from '../../vendor/shared/remote-chat/compressImage';
import { UploadPolicyError } from '../../vendor/shared/remote-chat/policy';

export function IncomingShareProvider({ lounge, openAgent, children }: {
  lounge: ShareLounge; openAgent: () => void; children: ReactNode;
}) {
  const { batch, finish } = useIncomingInbox();
  const [agentId, setAgentId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [batch?.id]);
  const styles = useLoungeStyles();
  const request = useMemo(() => !batch || agentId !== batch.id ? undefined : {
    batch, complete: () => finish(batch.id), fail: (cause: unknown) => {
      setError(cause instanceof ImagePolicyError || cause instanceof UploadPolicyError
        ? displayError(cause.message) : t('client.chat.couldNotAddTheFilePleaseChooseItAgain'));
      setAgentId('');
    },
  }, [agentId, batch, finish]);
  return <AgentShareContext.Provider value={request}>
    {request && <Pressable accessibilityRole="button" style={styles.chatRow} onPress={() => setAgentId('')}>
      <Text style={styles.link}>{t('client.downloads.share')}</Text>
      <Text style={[styles.muted, styles.heading]}>{t('client.threadActions.selectAnAvailableChat')}</Text>
    </Pressable>}
    {children}
    {batch && !request && <ShareSheet key={batch.id} batch={batch} lounge={lounge} initialError={error}
      onClose={() => finish(batch.id)} onAgent={() => { setAgentId(batch.id); openAgent(); }}
      onSent={retain => { finish(batch.id, retain); Toast.success(t('client.chatReliability.sent')); }} />}
  </AgentShareContext.Provider>;
}
