import { useChatSettingsStyles } from './ChatSettingsSheet';
import { textMetrics } from '../theme/text';
import { createThemedStyles } from '../theme/styles';
import { t, useLanguage } from '../i18n';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { SheetScrollView, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { CONTEXT_CAPACITY_PRESETS_K, type ContextSettingsApi } from '../../vendor/shared/remote-chat/contextSettings';
import { useContextSettings } from '../../vendor/shared/remote-chat/client/useContextSettings';
import { palette, useStyles } from './styles';

export function ChatContextSettings({ threadId, api, onClose, onNextTurn }: {
  threadId: string; api: ContextSettingsApi; onClose: () => void; onNextTurn: () => void;
}) {
  const styles = useStyles();
  const presetStyles = usePresetStyles();
  const menu = useChatSettingsStyles();
  useLanguage();
  const editor = useContextSettings(threadId, api);
  const save = async () => { if (await editor.save(onNextTurn)) onClose(); };
  return <BottomSheet visible fullWidthContent title={t("client.chat.conversationContext")} onClose={onClose}
    maxWidth={SHEET_READABLE_WIDTH} onBack={editor.saving ? undefined : onClose}
    dismissible={!editor.saving} actions={[
      { label: t("client.accounts.cancel"), onPress: onClose, disabled: editor.saving },
      { label: t("client.projectBrowser.save"), tone: 'primary', onPress: save, loading: editor.saving,
        disabled: editor.loading || !editor.loaded },
    ]}>
    <SheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={menu.context}>
      {editor.hint && <Text style={menu.notice}>{t(editor.hint)}</Text>}
      {editor.loading && <ActivityIndicator accessibilityLabel={t("client.mobile.loadingContextSettings")} />}
      {editor.loaded && <>
        <Text style={presetStyles.title}>{t("client.chat.contextCapacityKTokens")}</Text>
        <TextInput accessibilityLabel={t("client.chat.contextCapacityKTokens")} keyboardType="decimal-pad"
          value={editor.value} onChangeText={editor.setValue} editable={!editor.saving}
          placeholder={t("client.chat.selectOrEnterCapacity")} style={[styles.input, styles.questionInput]}
          onSubmitEditing={() => { void save(); }} />
        <View style={presetStyles.options}>
          {CONTEXT_CAPACITY_PRESETS_K.map((capacity) => <Pressable key={capacity}
            accessibilityRole="button" accessibilityLabel={`${capacity}K`} disabled={editor.saving}
            accessibilityState={{ selected: Number(editor.value) === capacity, disabled: editor.saving }}
            style={[styles.choice, presetStyles.option, Number(editor.value) === capacity && styles.chosen,
              editor.saving && styles.disabled]}
            onPress={() => editor.setValue(String(capacity))}>
            <Text style={presetStyles.buttonText}>{capacity}K</Text>
          </Pressable>)}
        </View>
        <Text style={menu.notice}>{t("client.chat.1K1000TokensLeaveBlankToUseThe")}</Text>
        <Text style={menu.notice}>{t("client.chat.usageUpdatesAfterAReplySomeSpaceIsReservedSo")}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t("client.chat.restoreDefaults")} disabled={editor.saving}
          accessibilityState={{ disabled: editor.saving }} style={styles.button} onPress={() => editor.setValue('')}>
          <Text style={presetStyles.buttonText}>{t("client.chat.restoreDefaults")}</Text>
        </Pressable>
      </>}
      {!!editor.error && <Text accessibilityRole="alert" style={menu.error}>{t(editor.error)}</Text>}
      {!editor.loading && !editor.loaded && <Pressable accessibilityRole="button" accessibilityLabel={t("client.terminal.retry")}
        style={styles.button} onPress={editor.retry}>
        <Text style={presetStyles.buttonText}>{t("client.terminal.retry")}</Text>
      </Pressable>}
    </SheetScrollView>
  </BottomSheet>;
}

const usePresetStyles = createThemedStyles(color => ({
  title: { ...textMetrics(16, 24), color: color(palette.ink, 'ink'), fontWeight: '700' },
  buttonText: { ...textMetrics(13, 20), color: color(palette.green, 'accent'), fontWeight: '700' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { minHeight: 44, justifyContent: 'center' },
}));
