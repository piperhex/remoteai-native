import { displayError } from '../i18n/index';
import { randomUUID } from 'expo-crypto';
import { useComposerSuggestion } from '../../vendor/shared/chat/useComposerSuggestion';
import { useComposerFileReferences } from '../../vendor/shared/chat/ChatFileReferences';
import { useComposerImageAnnotations } from '../../vendor/shared/chat/ImageAnnotations';
import { useDownloadedFileReceiver } from '../../vendor/shared/chat/DownloadedFileContext';
import { useReceiveWebhookDraft } from '../../vendor/shared/webhooks/useWebhookDraft';
import type { ConnectionMode } from '../../vendor/shared/remote-chat/protocol';
import { ComposerSuggestion } from './ComposerSuggestion';
import type { PromptSuggestionSource } from '../../vendor/shared/chat/nextPromptSuggestion';
import { ComposerInput } from './ComposerInput';
import { t, useLanguage } from '../i18n';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { QueueDraft } from '../../vendor/shared/remote-chat/queue';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { ChatSettings } from './ChatSettings';
import { useCliGui } from '../../vendor/shared/cli-gui/context';
import { hubServiceIds } from '../../vendor/shared/cli-gui/hubSession';
import type { ChatConnectionProps } from './ChatProfileMenu';
import { ComposerGoal } from './ComposerGoal';
import { useComposerMode } from '../../vendor/shared/remote-chat/client/useComposerMode';
import type { RemoteGoals } from '../../vendor/shared/remote-chat/client/goals';
import type { ThreadGoal } from '../../vendor/shared/conversation/goalTypes';
import type { ReadUsage } from '../../vendor/shared/remote-chat/usage';
import type { ReadConversationMetrics } from '../../vendor/shared/remote-chat/conversationMetrics';
import type { ContextSettingsApi } from '../../vendor/shared/remote-chat/contextSettings';
import { ComposerActionButton } from './ComposerActionButton';
import { ComposerDictation } from './dictation/ComposerDictation';
import type { DictationClient } from '../../vendor/shared/chat/dictation/client';
import { ComposerModelButton } from './ComposerModelButton';
import { ComposerAddMenu, type ComposerAddAction } from './ComposerAddMenu';
import { ComposerPopover } from './ComposerPopover';
import { ComposerPluginMenu } from './ComposerPluginMenu';
import { ComposerConversationMenu } from './ComposerConversationMenu';
import { ComposerComputerMenu } from './ComposerComputerMenu';
import { ComposerSshMenu } from './ComposerSshMenu';
import type { ComposerSshProfiles } from '../../vendor/shared/chat/useSshCandidates';
import type { ConversationSearch } from '../../vendor/shared/chat/useConversationCandidates';
import { ComposerReferences } from './ComposerReferences';
import type { UploadProgress } from '../../vendor/shared/remote-chat/uploadProgress';
import { ComposerQuotes } from './ComposerQuotes';
import { useChatQuotes } from './ChatQuotes';
import { replyWithQuotes } from './replyQuotes';
import { ComposerProjectFiles } from './ComposerProjectFiles';
import { ComposerFileMenu } from './ComposerFileMenu';
import { useComposerAttachments } from './useComposerAttachments';
import { useAgentShareReceiver } from '../incoming/AgentShare';
import { validatePhotos } from './chatPhotos';
import type { RemoteComposerCatalog } from '../../vendor/shared/remote-chat/composerCatalog';
import type { ProjectFilesRequest, ProjectFilesResponse } from '../../vendor/shared/remote-chat/projectFiles';
import { chatAttachmentDataLimit, remoteAttachments, validateUploadedFiles } from '../../vendor/shared/remote-chat/composerAttachments';
import { composerAction, CONTINUE_MESSAGE } from '../../vendor/shared/remote-chat/composerAction';
import { ChatPhotoPicker } from './ChatPhotoPicker';
import { useChatPhotos } from './useChatPhotos';
import { ChatCommandMenu } from './ChatCommandMenu';
import { useComposerMenu } from './useComposerMenu';
import type { SkillCatalogState } from './skillCatalog';
import { useChatDraft } from '../../vendor/shared/remote-chat/client/useChatDraft';
import type { Model, SendInput, ThreadTokenUsage } from './types';
import { useStyles } from './styles';
import { MODEL_CATALOG_TIMEOUT, type ComposerSettings } from '../../vendor/shared/remote-chat/composer';
import { textMetrics } from '../theme/text';
import { ChatQueue } from './ChatQueue';
import type { QueueProps } from '../../vendor/shared/remote-chat/client/queueProps';
import { useQueueEditor } from '../../vendor/shared/remote-chat/client/useQueueEditor';

interface Props {
  agentPrompt?: string;
  recoveredEdit?: QueueDraft;
  consumeRecoveredEdit?: () => void;
  loadComputers?: import('../../vendor/shared/conversation/computerReferences').LoadRemoteComputers;
  sshProfiles?: ComposerSshProfiles;
  dictation?: DictationClient;
  projectPicker?: ReactNode;
  suggestions?: PromptSuggestionSource;
  connection: ChatConnectionProps;
  upload?: UploadProgress;
  reconnecting?: boolean;
  goals?: RemoteGoals;
  planModeSupported?: boolean;
  goal?: ThreadGoal | null;
  goalBusy?: boolean;
  queue?: QueueProps;
  contextSettings: ContextSettingsApi;
  tokenUsage?: ThreadTokenUsage;
  readUsage: ReadUsage;
  readConversationMetrics: ReadConversationMetrics;
  usageActive: boolean;
  models: Model[];
  selection: ComposerSettings;
  settingsBusy: boolean;
  settingsError: string;
  updateSettings: (settings: Partial<ComposerSettings>) => Promise<void>;
  refreshModels: () => Promise<void>;
  threadId: string | null;
  draftScope?: string | null;
  active: boolean;
  browserClient?: import('../../vendor/shared/browser/automation').BrowserClient;
  browserAnnotationMode?: ConnectionMode;
  downloadAttachmentMode?: ConnectionMode;
  incomingMode?: ConnectionMode;
  ready: boolean;
  sending: boolean;
  running: boolean;
  interrupted?: boolean;
  send: (input: SendInput) => Promise<boolean>;
  interrupt: () => Promise<void>;
  catalog: SkillCatalogState & { refresh: () => void };
  cwd: string;
  compactReason: string | null;
  compacting: boolean;
  compact: () => Promise<boolean>;
  loadCatalog: (cwd: string) => Promise<RemoteComposerCatalog>;
  loadFiles: (options: ProjectFilesRequest) => Promise<ProjectFilesResponse>;
  loadConversations: ConversationSearch;
}

export function ChatComposer({ agentPrompt, loadComputers, sshProfiles, dictation, projectPicker, suggestions,
  models, selection, settingsBusy, settingsError, recoveredEdit, consumeRecoveredEdit,
  updateSettings, refreshModels,
  readUsage, readConversationMetrics, usageActive, tokenUsage, contextSettings, connection, queue, goals, goal, goalBusy,
  planModeSupported, threadId, draftScope = threadId, active, browserClient, browserAnnotationMode,
  downloadAttachmentMode, incomingMode, ready, sending, running, upload,
  reconnecting = false, interrupted = false, send, interrupt,
  catalog, cwd, compactReason, compacting, compact, loadCatalog, loadFiles, loadConversations }: Props) {
  const styles = useStyles();
  useLanguage();
  const cli = useCliGui();
  const { codexId, contextId, metricsId } = hubServiceIds(cli?.state, threadId);
  const external = !!cli && cli.state.engine !== 'codex';
  const [settings, setSettings] = useState(false);
  useEffect(() => { setSettings(false); }, [cli?.state.engine]);
  useEffect(() => { if (active && ready && threadId) void goals?.load(threadId); }, [goals, threadId, active, ready]);
  const [adding, setAdding] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [dictationBusy, setDictationBusy] = useState(false);
  const [projectFiles, setProjectFiles] = useState<'files' | 'photos' | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const anchor = useRef<View>(null);
  const [anchorHeight, setAnchorHeight] = useState(0);
  const attachments = useComposerAttachments({ threadId: draftScope, sending });
  const readCatalog = useCallback(() => loadCatalog(cwd), [loadCatalog, cwd]);
  const photos = useChatPhotos({ threadId: draftScope, sending });
  const quoteDraft = useChatQuotes();
  const disabled = !ready || settingsBusy || compacting;
  const recovered = useMemo(() => recoveredEdit && { ...recoveredEdit, images: [], attachments: [] }, [recoveredEdit]);
  const draft = useChatDraft({ threadId: draftScope, sending,
    disabled: disabled || photos.busy || attachments.busy || dictationBusy, selection, send, recovered,
    consumeRecovered: () => {
      if (!recoveredEdit) return;
      photos.append(recoveredEdit.images.map(dataUrl => ({ id: randomUUID(), uri: dataUrl, dataUrl })));
      attachments.restore(current => [...current, ...(recoveredEdit.attachments ?? [])]);
      consumeRecoveredEdit?.();
    } });
  const menu = useComposerMenu({ draft, scope: `${threadId ?? ''}:${cwd}`, active,
    refresh: catalog.refresh, compact });
  const mode = useComposerMode({
    threadId: draftScope, sending, running, enabled: !!goals, planSupported: !!planModeSupported,
    report: key => setAttachmentError(t(key)),
    consume: () => {
      menu.close(); draft.setText(''); menu.setSelection({ start: 0, end: 0 }); menu.input.current?.focus();
    },
  });
  const quoteCount = quoteDraft?.quotes.length ?? 0;
  const previousQuoteCount = useRef(0);
  useEffect(() => {
    const added = quoteCount > previousQuoteCount.current;
    previousQuoteCount.current = quoteCount;
    if (!added || !active) return;
    const frame = requestAnimationFrame(() => menu.input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [quoteCount, active, menu.input]);
  const hasDraft = draft.hasContent || photos.photos.length > 0 || attachments.items.length > 0
    || Boolean(quoteDraft?.quotes.length);
  const queueEditor = useQueueEditor({ threadId: draftScope, queue,
    disabled: !active || disabled || sending || photos.busy || attachments.busy || hasDraft || dictationBusy,
    restore: (message) => {
      mode.restore(message);
      draft.restore({ ...message, images: [], attachments: [] });
      photos.restore(message.images); attachments.restore(message.attachments ?? []);
      menu.setSelection({ start: message.text.length, end: message.text.length });
      requestAnimationFrame(() => menu.input.current?.focus());
    } });
  const suggestion = useComposerSuggestion({ source: suggestions, value: draft.text,
    blocked: !active || !usageActive || disabled || sending || running || hasDraft || photos.busy || attachments.busy
      || dictationBusy
      || queueEditor.loading || menu.open || adding || settings || !!projectFiles || !!mode.current,
    fill: text => { draft.setText(text); menu.setSelection({ start: text.length, end: text.length });
      menu.input.current?.focus(); } });
  const compactField = !suggestion.text && !mode.current && !goal && !draft.text.length && !hasDraft
    && !photos.busy && !photos.error;
  useEffect(() => { if (!active) { setSettings(false); setAdding(false); setProjectFiles(null); } }, [active]);
  useEffect(() => { setSettings(false); setAdding(false); setProjectFiles(null); setAttachmentError(''); }, [threadId]);
  useEffect(() => { setProjectFiles(null); }, [cwd]);
  const action = composerAction({ running: running && (!hasDraft || external && !queue),
    interrupted: interrupted && !mode.current, hasDraft });
  const attachmentBusy = sending || photos.busy || attachments.busy || queueEditor.loading;
  useReceiveWebhookDraft({
    active: active && !disabled && !attachmentBusy && !dictationBusy && !external, threadId, cwd,
    add: file => attachments.addDownloadedFile(file, browserAnnotationMode ?? 'relay'),
    failed: () => setAttachmentError(t('client.webhooks.draftFailed')),
    focus: () => { mode.exit(); menu.input.current?.focus(); },
  });
  useAgentShareReceiver(JSON.stringify([draftScope, cwd]),
    !attachmentBusy && !dictationBusy && !mode.goal ? incomingMode : undefined, prepared => {
      const nextPhotos = [...photos.photos, ...prepared.photos];
      const nextFiles = [...attachments.items, ...prepared.attachments];
      validatePhotos(nextPhotos, incomingMode);
      remoteAttachments(nextFiles, incomingMode);
      photos.append(prepared.photos);
      attachments.restore(nextFiles);
    });
  useComposerFileReferences({ scope: `${threadId ?? ''}:${cwd}`,
    enabled: active && !disabled && !attachmentBusy && !mode.goal, add: attachments.add,
    addQuote: quote => quoteDraft?.add({ ...quote, role: 'tool' }) ?? false,
    focus: () => menu.input.current?.focus() });
  useComposerImageAnnotations({ browser: browserClient && quoteDraft
    ? { client: browserClient, threadId, add: quote => quoteDraft.add({ ...quote, role: 'tool' }) } : undefined, scope: JSON.stringify([draftScope, cwd]), mode: browserAnnotationMode,
    enabled: !!browserAnnotationMode && !disabled && !attachmentBusy && !dictationBusy && !mode.goal,
    add: photos.addAnnotated, focus: () => menu.input.current?.focus() });
  useDownloadedFileReceiver({ scope: JSON.stringify([draftScope, cwd]), add: attachments.addDownloadedFile,
    mode: !disabled && !attachmentBusy && !dictationBusy && !mode.goal ? downloadAttachmentMode : undefined });
  const cannotSend = disabled || attachmentBusy || goalBusy || (!!mode.current && running)
    || (action === 'send' && !hasDraft);
  const actionDisabled = dictationBusy || (action === 'pause' ? !ready || pausing : cannotSend);
  const submit = async () => {
    if (actionDisabled) return;
    if (action === 'pause') {
      setPausing(true);
      try { await interrupt(); } finally { setPausing(false); }
      return;
    }
    const message = mode.prepare(draft.text);
    if (!message) return;
    const submittedPhotos = photos.photos;
    const submittedAttachments = attachments.items;
    const submittedQuotes = quoteDraft?.quotes ?? [];
    const size = submittedPhotos.reduce((total, photo) => total + photo.dataUrl.length, 0)
      + submittedAttachments.reduce((total, item) => total + (item.data?.length ?? 0), 0);
    try { validateUploadedFiles(submittedAttachments); }
    catch (cause) { setAttachmentError(cause instanceof Error ? cause.message : t("client.chat.couldNotSendTheFilePleaseChooseItAgain")); return; }
    if (size > chatAttachmentDataLimit()) { setAttachmentError(t("client.chat.attachmentsAreTooLargeRemoveSomePhotosOrFilesAnd")); return; }
    setAttachmentError('');
    const text = replyWithQuotes(action === 'continue' ? CONTINUE_MESSAGE : message.text, submittedQuotes);
    const sent = await draft.submit({ text, goalMode: message.mode === 'goal',
      planMode: message.planMode, continueInterrupted: action === 'continue',
      images: submittedPhotos.map((photo) => photo.dataUrl), attachments: submittedAttachments,
      onAccepted: () => {
        photos.clearSubmitted(submittedPhotos); attachments.clearSubmitted(submittedAttachments);
        quoteDraft?.clearSubmitted(submittedQuotes);
      } });
    if (sent) mode.accepted();
  };
  const chooseAdd = (choice: ComposerAddAction) => {
    setAdding(false); setAttachmentError('');
    if (choice === 'plugins') { menu.openPlugins(); return; }
    Keyboard.dismiss();
    if (choice === 'file') { void attachments.pick(); return; }
    if (choice === 'projectFiles' || choice === 'projectPhotos') {
      setProjectFiles(choice === 'projectPhotos' ? 'photos' : 'files'); return;
    }
    void photos.pick(choice);
  };
  const menuContent = () => {
    if (menu.computers) return <ComposerComputerMenu query={menu.query} load={loadComputers}
      ready={ready && !attachmentBusy} close={menu.close}
      choose={reference => { if (attachments.add(reference)) menu.consumeTrigger(); }} />;
    if (menu.ssh) return <ComposerSshMenu query={menu.query} profiles={sshProfiles}
      ready={ready && !attachmentBusy} close={menu.close}
      choose={reference => { if (attachments.add(reference)) menu.consumeTrigger(); }} />;
    if (menu.files) return <ComposerFileMenu key={`${threadId}:${cwd}`} query={menu.query}
      threadId={codexId} cwd={cwd} ready={ready && !attachmentBusy} load={loadFiles} close={menu.close}
      choose={reference => { if (attachments.add(reference)) menu.consumeTrigger(); }} />;
    if (menu.conversations) return <ComposerConversationMenu key={threadId} query={menu.query}
      threadId={codexId} ready={ready && !attachmentBusy} load={loadConversations} close={menu.close}
      choose={reference => { if (attachments.add(reference)) menu.consumeTrigger(); }} />;
    if (menu.plugins) return <ComposerPluginMenu catalog={catalog} query={menu.query} load={readCatalog}
      chooseSkill={menu.choose}
      choosePlugin={plugin => { if (attachments.addPlugin(plugin)) menu.consumeTrigger(); }} />;
    return <ChatCommandMenu catalog={catalog} query={menu.query} skillsOnly={menu.skillsOnly}
      compactReason={compactReason} choose={menu.choose}
      goal={goals ? () => { menu.consumeTrigger(); mode.enter('goal'); } : undefined}
      plan={goals ? () => { menu.consumeTrigger(); mode.enter('plan'); } : undefined}
      planUnavailable={!planModeSupported}
      compact={external ? undefined : () => { void menu.runCompact(); }} close={menu.close} />;
  };
  return <View style={styles.composerDock}>
    {queue && <ChatQueue {...queue} {...queueEditor} />}
    {projectPicker}
    <View style={[styles.composer, compactField && styles.composerCompact]}>
    {!!draft.error && <Text accessibilityRole="alert" style={styles.error}>{displayError(draft.error)}</Text>}
    {!settings && settingsError === MODEL_CATALOG_TIMEOUT &&
      <Text accessibilityRole="alert" style={[styles.error, textMetrics(12, 18)]}>{displayError(settingsError)}</Text>}
    {compacting && <Text style={styles.subtitle}>{t("client.chat.compactingContext")}</Text>}
    {!!(attachmentError || attachments.error) && <Text accessibilityRole="alert" style={styles.error}>
      {displayError(attachmentError || attachments.error)}</Text>}
    {attachments.busy && <Text style={styles.status}>{t("client.chat.loadingFile")}</Text>}
    {menu.open && <ComposerPopover anchor={anchor} anchorHeight={anchorHeight} wide close={menu.close}>
      {menuContent()}
    </ComposerPopover>}
    <View ref={anchor} collapsable={false} style={[styles.composerField, compactField && styles.composerFieldCompact]}
      onLayout={({ nativeEvent }) => setAnchorHeight(nativeEvent.layout.height)}>
      <ScrollView style={styles.composerContent} keyboardShouldPersistTaps="always" nestedScrollEnabled
        contentContainerStyle={styles.composerContentInner}>
      <ChatPhotoPicker photos={photos} disabled={sending} active={active}
        upload={sending ? upload : undefined} reconnecting={reconnecting} />
      <ComposerReferences items={attachments.items} disabled={attachmentBusy} remove={attachments.remove}
        upload={sending ? upload : undefined} reconnecting={reconnecting} />
      <ComposerQuotes disabled={sending} active={active} />
      <ComposerSuggestion text={suggestion.text} accept={suggestion.accept} />
      <ComposerInput key={draftScope} ref={menu.input} accessibilityLabel={t("client.chat.chatMessage")}
        compact={compactField}
        onPasteAttachment={active && !attachmentBusy && !mode.goal
          ? text => attachments.addPastedText(text, incomingMode) : undefined}
        multiline value={draft.text} maxLength={100_000} selection={menu.selection} editable={!queueEditor.loading}
        onFocus={() => setAdding(false)}
        onSendShortcut={() => { if (active && action !== 'pause') void submit(); }}
        onSelectionChange={(event) => menu.setSelection(event.nativeEvent.selection)}
        onChangeText={text => {
          if (mode.handleLineBreak(draft.text, text)) return;
          if (text) suggestion.dismiss(); else suggestion.restore();
          draft.setText(text);
        }}
        placeholder={!ready ? t('client.chat.connectToSendAMessage') : mode.goal
          ? t('client.chat.describeYourGoal') : mode.plan ? t('client.composer.planPlaceholder')
            : agentPrompt ?? t('client.fileReferences.filesConversations')} />
      </ScrollView>
      <View pointerEvents="box-none" style={[styles.composerActions, compactField && styles.composerActionsCompact]}>
        <View style={styles.composerLeading}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("client.chat.addContent")}
            style={styles.composerAdd}
            accessibilityState={{ expanded: adding }} onPress={() => {
              menu.close(); menu.input.current?.blur(); Keyboard.dismiss(); setAdding(current => !current);
            }}>
            <Text style={[styles.composerAddText, adding && styles.composerAddExpanded]}>+</Text>
          </Pressable>
          {goals && <ComposerGoal key={`goal:${threadId}:${active}`} mode={mode.current} goal={goal}
            disabled={sending || !!goalBusy || (!!goal && !ready)}
            exit={() => { mode.exit(); menu.input.current?.focus(); }}
            remove={() => { if (threadId) void goals.clear(threadId); }} />}
        </View>
        <View style={styles.composerTrailing}>
          <ComposerModelButton models={models} selection={selection} compact={compactField}
            onPress={() => { setAdding(false); setSettings(true); }} />
          {dictation ? <ComposerDictation key={`dictation:${threadId}:${cwd}`} client={dictation}
            active={active && ready && !sending && !compacting && !settings && !settingsBusy && !goalBusy}
            visible={action === 'send' && !hasDraft}
            disabled={!active || disabled || attachmentBusy || !!goalBusy || (!!mode.current && running)}
            onBusyChange={setDictationBusy} onText={text => {
              draft.appendDictation(text); requestAnimationFrame(() => menu.input.current?.focus());
            }}>
            <ComposerActionButton action={action} disabled={actionDisabled} busy={pausing || sending}
              onPress={() => { void submit(); }} />
          </ComposerDictation> : <ComposerActionButton action={action} disabled={actionDisabled} busy={pausing || sending}
            onPress={() => { void submit(); }} />}
        </View>
      </View>
    </View>
    {projectFiles && <ComposerProjectFiles imagesOnly={projectFiles === 'photos'} threadId={codexId} cwd={cwd}
      load={loadFiles} close={() => setProjectFiles(null)} choose={(file) => {
        if (attachments.add({ kind: 'file', name: file.name, path: file.path })) setProjectFiles(null);
      }} />}
    {settings && <ChatSettings models={models} selection={selection} connection={connection}
      cwd={cwd} hideProfile={!!agentPrompt} cliLocked={!!agentPrompt || sending || running || !!mode.current}
      threadId={contextId} metricsId={metricsId} contextSettings={contextSettings}
      readUsage={readUsage} usageActive={active && usageActive} tokenUsage={tokenUsage}
      readConversationMetrics={readConversationMetrics}
      saving={settingsBusy} error={settingsError} ready={ready} refreshModels={refreshModels}
      updateSettings={updateSettings} onClose={() => setSettings(false)} />}
  </View>
    {adding && <ComposerAddMenu busy={attachmentBusy} choose={chooseAdd} close={() => setAdding(false)} />}
  </View>;
}
