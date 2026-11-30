import Feather from '@expo/vector-icons/Feather';
import { FlatList, Pressable, Text, View } from 'react-native';
import { displayError, t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { useComputerCandidates } from '../../vendor/shared/chat/useComputerCandidates';
import { computerCandidates, computerReference, computerStatus,
  type LoadRemoteComputers } from '../../vendor/shared/conversation/computerReferences';
import type { AttachmentReference } from '../../vendor/shared/conversation/attachmentTypes';
import { computerDetails } from '../../vendor/shared/remote-chat/devices';

export function ComposerComputerMenu(props: {
  query: string; ready: boolean; load?: LoadRemoteComputers;
  choose: (reference: AttachmentReference) => void; close: () => void;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const { query, ready, load, choose, close } = props;
  const result = useComputerCandidates({ active: true, connected: ready, load });
  const entries = ready ? computerCandidates(result.items, query) : [];
  return <View accessibilityLabel={t('client.settings.chooseAComputer')} style={styles.root}>
    <View style={styles.heading}>
      <Text style={styles.detail}>#@ {t('client.settings.chooseAComputer')}</Text>
      <Pressable accessibilityRole="button"
        accessibilityLabel={t('client.mobile.close', { value1: t('client.settings.chooseAComputer') })}
        onPress={close} hitSlop={8}>
        <Feather name="x" size={18} color={color('#777', 'muted')} />
      </Pressable>
    </View>
    <FlatList data={entries} keyExtractor={computer => computer.deviceId} style={styles.list}
      keyboardShouldPersistTaps="always" nestedScrollEnabled
      renderItem={({ item }) => <Pressable accessibilityRole="menuitem" disabled={!ready || !item.available}
        onPress={() => choose(computerReference(item))}
        style={({ pressed }) => [styles.option, pressed && styles.pressed, !item.available && styles.unavailable]}>
        <Feather name="monitor" size={18} color={color('#777', 'muted')} />
        <View style={styles.text}>
          <Text style={styles.title}>{computerReference(item).name}</Text>
          <Text style={styles.detail}>{computerDetails(item)} · {t(computerStatus(item))} · {item.deviceId}</Text>
        </View>
      </Pressable>}
      ListFooterComponent={<>
        {!ready && <Text style={styles.message}>{t('client.chat.connectToSendAMessage')}</Text>}
        {ready && result.loading && <Text style={styles.message}>{t('client.mobile.loading')}</Text>}
        {ready && !!result.error && <Text accessibilityRole="alert" style={styles.message}>
          {displayError(result.error)}</Text>}
        {ready && !result.loading && !result.error && !entries.length && <Text style={styles.message}>
          {t('client.workspaceSettings.noMatchingComputers')}</Text>}
      </>} />
  </View>;
}

const useStyles = createThemedStyles(color => ({
  root: { flexShrink: 1, maxWidth: 400 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  list: { maxHeight: 250, flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10, borderRadius: 12 },
  text: { flex: 1, minWidth: 0 },
  title: { ...textMetrics(14, 21), color: color('#161616', 'ink') },
  detail: { ...textMetrics(12, 18), color: color('#777', 'muted') },
  message: { ...textMetrics(12, 18), color: color('#777', 'muted'), margin: 12 },
  unavailable: { opacity: 0.55 },
  pressed: { backgroundColor: color('#f2f2f2', 'elevated') },
}));
