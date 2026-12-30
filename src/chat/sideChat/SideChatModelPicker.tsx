import { Keyboard, Pressable, Text, TextInput, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SideChatControls } from '../../../vendor/shared/conversation/sideChat/useSideChat';
import { useSideChatPicker, type SideChatPicker } from '../../../vendor/shared/conversation/sideChat/useSideChatPicker';
import { BottomSheet } from '../../components/BottomSheet';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { t } from '../../i18n';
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
    titleAction={refresh} onBack={back} onClose={back}>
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

export function SideChatModelPicker({ chat }: { chat: SideChatControls }) {
  const picker = useSideChatPicker(chat);
  return <>
    <ComposerModelButton models={chat.models} selection={picker.settings} compact={false} disabled={picker.disabled}
      onPress={() => { Keyboard.dismiss(); picker.open(); }} />
    {picker.visible && <ChatSettingsSheet nestedOpen={picker.choosing} close={picker.close}
      panels={picker.choosing && <ModelList chat={chat} picker={picker} />}>
      <ChatSettingsFields fields={picker.fields} openModel={picker.openModels} change={picker.change} />
    </ChatSettingsSheet>}
  </>;
}
