import { useContextSettingsSheet } from '../../vendor/shared/remote-chat/client/useContextSettingsSheet';
import { displayError } from '../i18n/index';
import { t, useLanguage } from '../i18n';
import { useEffect, useState } from 'react';
import { Pressable, Text } from 'react-native';
import type { Model, ThreadTokenUsage } from './types';
import { MODEL_CATALOG_TIMEOUT, type ComposerSettings } from '../../vendor/shared/remote-chat/composer';
import { composerSettingsFields, settingsNotice,
  type SettingField } from '../../vendor/shared/remote-chat/settingsMenu';
import { useStyles } from './styles';
import { ChatUsage } from './ChatUsage';
import type { ReadUsage } from '../../vendor/shared/remote-chat/usage';
import type { ReadConversationMetrics } from '../../vendor/shared/remote-chat/conversationMetrics';
import type { ContextSettingsApi } from '../../vendor/shared/remote-chat/contextSettings';
import { ChatContextSettings } from './ChatContextSettings';
import { ChatProfileMenu, type ChatConnectionProps } from './ChatProfileMenu';
import { ChatSettingsFields, ChatSettingsModelSheet } from './ChatSettingsFields';
import { ChatSettingsSheet, useChatSettingsStyles } from './ChatSettingsSheet';
import { ChatImageAccountSettings } from './ChatImageAccountSettings';
import { textOnlyChat } from '../../vendor/shared/conversation/imageGeneration';
import { useCliGui } from '../../vendor/shared/cli-gui/context';
import { cliSettingsFields, cliSettingsPatch } from '../../vendor/shared/cli-gui/settingsFields';

interface Props {
  connection: ChatConnectionProps;
  cliLocked?: boolean;
  hideProfile?: boolean;
  cwd?: string;
  threadId: string | null;
  metricsId?: string | null;
  contextSettings: ContextSettingsApi;
  tokenUsage?: ThreadTokenUsage;
  readUsage: ReadUsage;
  readConversationMetrics: ReadConversationMetrics;
  usageActive: boolean;
  models: Model[];
  selection: ComposerSettings;
  saving: boolean;
  ready: boolean;
  error: string;
  updateSettings: (settings: Partial<ComposerSettings>) => Promise<void>;
  refreshModels: () => Promise<void>;
  onClose: () => void;
}

export function ChatSettings({ models, selection, saving, ready, error, updateSettings, refreshModels, onClose,
  readUsage, readConversationMetrics, usageActive, tokenUsage, threadId, metricsId = threadId,
  contextSettings, connection,
  cliLocked = false, hideProfile, cwd }: Props) {
  const styles = useStyles();
  const cli = useCliGui();
  const external = !!cli && cli.state.engine !== 'codex';
  useLanguage();
  const [field, setField] = useState<SettingField | null>(null);
  const context = useContextSettingsSheet(threadId, ready && !external);
  const menu = useChatSettingsStyles();
  const [imagesOpen, setImagesOpen] = useState(false);
  const nestedOpen = field !== null || context.open || imagesOpen;
  useEffect(() => { if (!ready || external || !connection.images) setImagesOpen(false); },
    [ready, external, connection.images]);
  const warning = error === MODEL_CATALOG_TIMEOUT ? error : undefined;
  const notice = settingsNotice({ saving, ready, error });
  const fields = external ? cliSettingsFields(cli.state, ready, selection) : composerSettingsFields(models, selection);
  const selectInline = (field: SettingField, value: string) => {
    if (external && field !== 'speed') return cli.controller.patch(cliSettingsPatch(cli.state, field, value));
    if (value !== selection[field] || error) void updateSettings({ [field]: value });
  };
  const choose = async (value: string) => {
    if (!field) return;
    if (external) cli.controller.patch(cliSettingsPatch(cli.state, field, value));
    else if (value !== selection[field] || error) await updateSettings({ [field]: value });
    setField((current) => current === field ? null : current);
  };
  return <ChatSettingsSheet nestedOpen={nestedOpen} close={onClose} panels={<>
    {imagesOpen && connection.images && <ChatImageAccountSettings api={connection.images}
      textOnly={textOnlyChat(models, selection.model)} close={() => setImagesOpen(false)} />}
    {context.open && threadId && ready && <ChatContextSettings key={threadId} threadId={threadId}
      api={contextSettings} onClose={context.close} onNextTurn={context.confirm} />}
    {field && <ChatSettingsModelSheet field={fields[0]} ready={ready} refresh={refreshModels} warning={warning}
      choose={value => { void choose(value); }} close={() => setField(null)} />}
  </>}>
      <ChatUsage read={readUsage} active={usageActive && !nestedOpen} ready={ready} tokenUsage={tokenUsage}
        readConversationMetrics={readConversationMetrics} threadId={metricsId}
        onContextSettings={threadId && ready && !external ? context.show : undefined} />
      {context.saved && <Text style={menu.notice} accessibilityLiveRegion="polite">
        {t('client.chatSettings.context.saved')}
      </Text>}
      {!hideProfile && <ChatProfileMenu {...connection} variant="settings" ready={ready} active={usageActive}
        cliLocked={cliLocked} cliCwd={cwd} />}
      {!external && connection.images && <Pressable accessibilityRole="button" disabled={!ready}
        accessibilityLabel={t('client.imageGeneration.title')} accessibilityState={{ disabled: !ready }}
        style={[menu.entry, !ready && styles.disabled]} onPress={() => setImagesOpen(true)}>
        <Text style={[menu.title, styles.fill]}>{t('client.imageGeneration.title')}</Text>
        <Text style={menu.arrow}>›</Text>
      </Pressable>}
      <ChatSettingsFields fields={fields} openModel={() => setField('model')} change={selectInline} />
      {external && <Pressable accessibilityRole="button" disabled={fields[0].disabled}
        style={[styles.button, fields[0].disabled && styles.disabled]}
        onPress={() => { onClose(); void cli.controller.install(); }}>
        <Text style={styles.buttonText}>{t('client.cliGui.update')}</Text>
      </Pressable>}
      {(!external || error || selection.speed) && !!notice && <Text accessibilityRole={error ? 'alert' : undefined}
        style={error ? menu.error : menu.notice}>{displayError(notice)}</Text>}
      {!!error && !warning && <Pressable accessibilityRole="button" style={styles.button}
        onPress={() => { void updateSettings(selection); }}><Text style={styles.buttonText}>{t("client.chat.saveAgain")}</Text></Pressable>}
  </ChatSettingsSheet>;
}
