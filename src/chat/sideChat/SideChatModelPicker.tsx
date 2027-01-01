import { Keyboard, Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SideChatControls } from '../../../vendor/shared/conversation/sideChat/useSideChat';
import { useSideChatPicker, type SideChatPicker } from '../../../vendor/shared/conversation/sideChat/useSideChatPicker';
import { BottomSheet } from '../../components/BottomSheet';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { SHEET_READABLE_WIDTH } from '../../components/SheetScrollView';
import { displayText, t } from '../../i18n';
import { ChatSettingsFields } from '../ChatSettingsFields';
import { ChatSettingsSheet } from '../ChatSettingsSheet';
import { ComposerModelButton } from '../ComposerModelButton';
import { ModelRefreshButton } from '../ModelRefreshButton';
import { useSideStyles } from './styles';

function ModelList({ chat, picker }: { chat: SideChatControls; picker: SideChatPicker }) {
  const styles = useSideStyles();
  const { height } = useWindowDimensions();
  const title = t('client.shared.chooseModel');
  const back = () => { Keyboard.dismiss(); picker.open(); };
  const refresh = chat.refreshModels && <ModelRefreshButton ready={chat.canChooseModel}
    refreshModels={chat.refreshModels} />;
  return <BottomSheet visible fillHeight tall={height <= 340} fullWidthContent title={title}
    maxWidth={SHEET_READABLE_WIDTH} titleAction={refresh} onBack={back} onClose={back}>
    {picker.searchable && <TextInput accessibilityLabel={t('client.chat.searchModels')}
      placeholder={t('client.chat.searchModels')} placeholderTextColor={styles.muted.color}
      style={styles.search} value={picker.search} onChangeText={picker.setSearch} />}
    <IndicatorScrollView label={title} fill thumbColor={styles.muted.color}>
      {picker.matches.map(entry => {
        const current = chat.selection.model === entry.model;
        return <Pressable key={entry.model} accessibilityRole="button" accessibilityState={{ selected: current }}
          style={[styles.entry, current && styles.selected]}
          onPress={() => { Keyboard.dismiss(); picker.choose(entry.model); }}>
          <Text style={styles.label}>{entry.displayName || entry.model}</Text>
          {current && <Ionicons name="checkmark" size={18} color={styles.accent.color} />}
        </Pressable>;
      })}
      {!picker.matches.length && <Text style={styles.status}>{t('client.chat.noModelsFound')}</Text>}
    </IndicatorScrollView>
  </BottomSheet>;
}

const accessIcons = {
  'read-only': 'hand-left-outline', 'workspace-write': 'shield-checkmark-outline',
  'danger-full-access': 'shield-outline',
} as const;

export function SideChatModelPicker({ chat }: { chat: SideChatControls }) {
  const styles = useSideStyles();
  const picker = useSideChatPicker(chat);
  const access = picker.accessOption;
  const full = access?.value === 'danger-full-access';
  return <>
    {access && <Pressable accessibilityRole="button" disabled={!chat.canChooseAccess}
      accessibilityLabel={t('client.chat.access', { value1: displayText(access.label) })}
      accessibilityState={{ disabled: !chat.canChooseAccess, expanded: picker.pickingAccess }}
      style={[styles.icon, full && styles.fullAccess, !chat.canChooseAccess && styles.disabled]}
      onPress={() => { Keyboard.dismiss(); picker.openAccess(); }}>
      <Ionicons name={accessIcons[access.value]} size={19} color={full ? styles.warning.color : styles.muted.color} />
    </Pressable>}
    <View style={styles.fill} />
    <ComposerModelButton models={chat.models} selection={picker.settings} compact={false} disabled={picker.disabled}
      onPress={() => { Keyboard.dismiss(); picker.open(); }} />
    {picker.visible && <ChatSettingsSheet nestedOpen={picker.choosing} close={picker.close}
      panels={picker.choosing && <ModelList chat={chat} picker={picker} />}>
      <ChatSettingsFields fields={picker.fields} openModel={picker.openModels} change={picker.change} />
    </ChatSettingsSheet>}
  </>;
}
