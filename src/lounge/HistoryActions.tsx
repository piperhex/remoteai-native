import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Modal } from '../components/Modal';
import { t } from '../i18n';
import type { LoungeHistoryActions } from '../../vendor/shared/lounge/useLoungeHistoryActions';
import type { LoungeMessage } from '../../vendor/shared/lounge/types';
import { historyKey } from '../../vendor/shared/lounge/archive';
import { useLoungeStyles } from './styles';
import { useHistoryActionStyles } from './historyActionStyles';
import { useLoungeColor } from './theme';

export function HistoryActions({ actions }: { actions: LoungeHistoryActions }) {
  const styles = useHistoryActionStyles();
  return <>
    <View style={styles.toolbar}>
      <Action label={t('client.lounge.historySelect')} disabled={actions.selecting || actions.pending}
        press={actions.select} />
      <Action label={t('client.lounge.historyClear')} danger disabled={actions.pending}
        press={() => actions.request('all')} />
    </View>
    {actions.selecting && <View style={styles.toolbar}>
      <Text accessibilityRole="text" style={styles.count}>
        {t('client.lounge.historySelectedCount', { count: actions.selected.size })}</Text>
      <Action label={t('client.lounge.historyDeleteSelected')} danger
        disabled={!actions.selected.size || actions.pending} press={() => actions.request('selected')} />
      <Action label={t('client.lounge.historyCancelSelection')} disabled={actions.pending} press={actions.cancelSelection} />
    </View>}
  </>;
}

function Action({ label, press, disabled, danger }: {
  label: string; press: () => void; disabled?: boolean; danger?: boolean;
}) {
  const styles = useHistoryActionStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled: !!disabled }}
    onPress={press} style={[styles.button, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, danger && styles.danger]}>{label}</Text>
  </Pressable>;
}

export function SelectableHistoryRow({ actions, message, children }: {
  actions: LoungeHistoryActions; message: LoungeMessage; children: ReactNode;
}) {
  const styles = useHistoryActionStyles(), color = useLoungeColor();
  const checked = actions.selected.has(historyKey(message));
  return <Pressable disabled={!actions.selecting || actions.pending} onPress={() => actions.toggle(message)}
    accessible={actions.selecting} accessibilityRole={actions.selecting ? 'checkbox' : undefined}
    accessibilityState={{ checked, disabled: actions.pending }}
    accessibilityLabel={t('client.lounge.historySelectMessage', {
      account: message.sender.account, time: new Date(message.sentAt).toLocaleString(),
    })} style={[styles.row, actions.selecting && checked && styles.selected]}>
    {actions.selecting && <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22}
      color={color('#456c96', 'info')} style={styles.checkbox} accessible={false} />}
    <View style={styles.content} pointerEvents={actions.selecting ? 'none' : 'auto'}
      importantForAccessibility={actions.selecting ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={actions.selecting}>{children}</View>
  </Pressable>;
}

export function HistoryConfirmation({ actions }: { actions: LoungeHistoryActions }) {
  const styles = useLoungeStyles(), clearing = actions.confirmation === 'all';
  return <Modal visible={!!actions.confirmation} transparent animationType="fade"
    onRequestClose={actions.cancelConfirmation}>
    <View style={styles.overlay}><View style={styles.dialog} accessibilityViewIsModal>
      <Text accessibilityRole="header" style={styles.title}>
        {t(clearing ? 'client.lounge.historyClearTitle' : 'client.lounge.historyDeleteTitle')}</Text>
      <Text style={styles.text}>{t(clearing ? 'client.lounge.historyClearConfirm' : 'client.lounge.historyDeleteConfirm',
        { count: actions.selected.size })}</Text>
      {actions.error && <Text accessibilityRole="alert" style={styles.error}>{t('client.lounge.historyDeleteFailed')}</Text>}
      <View style={styles.actions}>
        <Action label={t('client.lounge.historyCancelSelection')} disabled={actions.pending}
          press={actions.cancelConfirmation} />
        <Action label={t(clearing ? 'client.lounge.historyClear' : 'client.lounge.historyDeleteSelected')}
          disabled={actions.pending} danger press={() => void actions.confirm()} />
      </View>
    </View></View>
  </Modal>;
}
