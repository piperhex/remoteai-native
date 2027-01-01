import { exampleKeys, type AgentView } from '../../vendor/shared/chat/discovery/agentContext';
import { useDiscoveryRequests } from '../../vendor/shared/chat/DiscoveryReferences';
import { useMemo, type ComponentProps, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { t, displayText } from '../i18n';
import { ChatListButton } from './ChatListButton';
import { ChatConnectionInfo } from './ChatConnectionInfo';
import { threadPresentation } from '../../vendor/shared/remote-chat/sidebar';
import type { RemoteDevice } from '../types';
import { useStyles } from './styles';
import type { useChat } from './useChat';
import type { useRemoteAgentHub } from '../../vendor/shared/cli-gui/useRemoteAgentHub';
import { cliErrorText } from '../../vendor/shared/cli-gui/errors';
import type { ChatConnectionProps } from './ChatProfileMenu';
import { CliPermissions } from './cli/CliPermissions';
import { CliRuntime } from './cli/CliRuntime';
import { remoteBrowserClient } from '../../vendor/shared/browser/remoteClient';
import { ImageAiContext } from '../../vendor/shared/chat/ImageAiContext';
import { imageAiSender } from '../../vendor/shared/remote-chat/client/imageAiSender';
import { prepareImageEdit } from './prepareImageEdit';
import { remotePromptSuggestion } from '../../vendor/shared/remote-chat/client/promptSuggestion';
import Storage from 'expo-sqlite/kv-store';
import { ChatApproval } from './ChatApprovals';
import { ChatAsyncQuestions } from './ChatAsyncQuestions';
import { ChatComposer } from './ChatComposer';
import { ChatProjectSwitch } from './ChatProjectSwitch';
import { ChatMessages } from './ChatMessages';
import { MobileUserMessage } from './MobileUserMessage';
import { mobileEditTarget } from '../../vendor/shared/remote-chat/client/mobileMessageEdit';
import { NativeDetailContext } from './ChatDeferredDetails';
import { ChatProcessing } from './ChatProcessing';
import { ChatImageContext } from './ChatImage';
import { ChatImagePreviewProvider } from './ChatImagePreview';
import { ChatFileProvider } from './ChatFilePreview';
import { ChatAttachmentMetadata } from '../../vendor/shared/chat/RemoteAttachmentMetadata';
import { ChatDrawerSurface } from './ChatDrawerSurface';
import { ChatTaskStatus } from './ChatTaskStatus';
import { TaskReviewProvider } from '../../vendor/shared/remote-chat/TaskReviewContext';
import { ChatRetryProvider } from '../../vendor/shared/remote-chat/ChatRetryProvider';
import { compactUnavailableReason } from '../../vendor/shared/remote-chat/client/composerCommands';
import { PresentationLinks, usePresentationLinks } from '../../vendor/shared/chat/projectPresentation';
import { WorkspaceLaunchersContext, useWorkspaceLaunchers } from '../../vendor/shared/chat/workspaceLaunchers';

interface Props {
  agent?: AgentView;
  chat: ReturnType<typeof useChat>;
  hub: ReturnType<typeof useRemoteAgentHub>;
  active: boolean;
  selected: boolean;
  error?: string;
  scope?: string;
  incoming?: boolean;
  acceptBrowserAnnotation?: boolean;
  acceptDownload?: boolean;
  device?: RemoteDevice;
  fileDeviceId?: string;
  drawer: boolean;
  openDrawer: () => void;
  tools: ReactNode;
  connection: ChatConnectionProps;
  swipe: Omit<ComponentProps<typeof ChatDrawerSurface>, 'children'>;
}

export function ChatConversation({ agent, chat, hub, active, selected, error = '', scope, incoming,
  acceptBrowserAnnotation, acceptDownload, connection, swipe, device, fileDeviceId, drawer,
  openDrawer, tools }: Props) {
  const styles = useStyles();
  const { controller, state, foreground, catalog } = chat;
  useDiscoveryRequests(controller.discovery);
  const { ready } = state;
  const { thread, external, state: cli, codexActions } = hub;
  const title = thread ? threadPresentation(thread, state.sidebar, displayText).title : t('client.chat.newChat');
  const runningTurn = ready ? hub.runningTurn : undefined;
  const edit = mobileEditTarget(state, active && foreground, hub.cliEditor);
  const browserClient = useMemo(() => remoteBrowserClient(controller), [controller]);
  const launchers = useWorkspaceLaunchers();
  const presentations = usePresentationLinks(launchers.launchers.get('files'));
  return <WorkspaceLaunchersContext.Provider value={launchers.register}>
    <PresentationLinks.Provider value={agent ? null : presentations}>
    {!agent && <View style={styles.header}>
      <ChatListButton client={controller.guiAccounts} active={active && foreground} ready={ready}
        expanded={drawer} onPress={openDrawer} />
      <View style={styles.headerContent}>
        <Text numberOfLines={1} style={styles.headerTitle}>
          {title}</Text>
        <ChatConnectionInfo state={state} controller={controller} device={device} active={active && foreground}
          chooseDevice={connection.chooseDevice} />
      </View>
      {!cli.origin && state.selected && state.selectedArchived && <Pressable accessibilityRole="button"
        style={styles.compactButton} disabled={!ready || hub.composer.running}
        onPress={() => { void controller.archive().then(openDrawer); }}>
        <Text style={styles.buttonText}>{t("client.chat.restore")}</Text></Pressable>}
      <View style={styles.headerTools}>
        <NativeDetailContext.Provider value={hub.details}>{tools}</NativeDetailContext.Provider>
      </View>
    </View>}
    {!!cli.error && <Text accessibilityRole="alert" style={styles.conversationError}>{cliErrorText(cli.error)}</Text>}
    <ChatTaskStatus state={external ? undefined : state} error={error} />
    {state.desktopOnly && <Text style={[styles.subtitle, { maxWidth: 400, paddingHorizontal: 16 }]}>
      {t("client.remoteDesktop.theDesktopIsReadyOpenRemoteDesktopAndSignIn")}</Text>}
    {selected && <ChatDrawerSurface {...swipe}>
    <ChatImageContext.Provider value={{ threadId: hub.id, ready, offline: true, standalone: !!agent,
      load: hub.imagePreview, save: controller.managedPreviews ? controller.savePreviewImage : undefined }}>
      <ImageAiContext.Provider value={{ enabled: active && ready && !state.selectedArchived
        && !state.sending && !state.settingsBusy && !state.workspaceBusy && !state.compacting,
        send: imageAiSender({ snapshot: controller.snapshot, send: hub.send }, prepareImageEdit) }}>
      <ChatImagePreviewProvider key={hub.id ?? 'new'} active={active} turns={thread?.turns}>
      <ChatFileProvider key={hub.id ?? 'new'} threadId={state.selected?.id ?? null} deviceId={fileDeviceId}
        active={active} ready={ready} load={controller.textPreview} videos={controller.videos} files={controller.files}>
      <ChatAttachmentMetadata controller={controller} ready={ready} threadId={state.selected?.id ?? null}>
      <TaskReviewProvider controller={controller} state={state} active={active && foreground}>
      <ChatRetryProvider controller={controller} state={state}>
      <NativeDetailContext.Provider value={hub.details}>
      <ChatMessages agent={agent?.target} key={hub.id ?? 'new'}
        thread={state.olderView?.display ?? state.olderView?.thread ?? thread}
        offline={!ready}
        welcome={!hub.installed && !hub.id ? <CliRuntime ready={ready} active={active} /> : undefined}
        renderUserMessage={agent || (!codexActions && !hub.cliEditor) ? undefined : (item, turn, onOpen) =>
          <MobileUserMessage item={item} onOpen={onOpen}
          load={hub.toolDetails} submit={hub.cliEditor?.submit ?? controller.messageEditor.submit}
          target={edit?.turnId === turn.id && edit.itemId === item.id ? edit : undefined} />}
        hasNewer={Boolean(hub.loadNewer)} loadNewer={hub.loadNewer} showLatest={hub.showLatest}
        onHistoryScroll={controller.onHistoryScroll}
        active={active && foreground}
        loading={state.historyLoading || hub.loading && !thread}
        loadingMore={state.historyLoadingMore || hub.loading && !!thread}
        hasMore={state.olderView?.page.hasMore ?? hub.hasOlder}
        loadOlder={async () => { await hub.loadOlder(); }} historyLoad={state.historyLoad}
        processing={runningTurn && <ChatProcessing key={runningTurn.id} turn={runningTurn}
          processing={external ? undefined : state.processing} active={active && ready && foreground} />} />
      </NativeDetailContext.Provider></ChatRetryProvider></TaskReviewProvider>
      </ChatAttachmentMetadata>
      </ChatFileProvider>
      </ChatImagePreviewProvider></ImageAiContext.Provider>
    </ChatImageContext.Provider>
    </ChatDrawerSurface>}
    {!hub.installed && !!hub.id && <CliRuntime ready={ready} active={active} />}
    {!!hub.session?.permissions.length && <CliPermissions session={hub.session} busy={!ready || cli.busy}
      respond={hub.controller.act} />}
    {ready && state.approvals.some((event) => event.params.threadId === state.selected?.id) &&
      <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={styles.padded} keyboardShouldPersistTaps="handled">
        {state.approvals.filter((event) => event.params.threadId === state.selected?.id).map((event) =>
          <ChatApproval key={String(event.id)} event={event} respond={(reply) => controller.respond(reply)} />)}
      </ScrollView>}
    <ChatAsyncQuestions thread={external ? null : state.selected} error={error}
      disabled={!ready || state.sending || state.settingsBusy || state.selectedArchived || state.queueBusy
        || state.compacting === state.selected?.id}
      answer={controller.answerAsyncQuestion} />
    <ChatComposer {...hub.composer} agentPrompt={agent && t(exampleKeys[agent.target.module])}
      browserClient={browserClient}
      recoveredEdit={controller.messageEditor.recoveredDrafts.get(hub.id ?? '')}
      consumeRecoveredEdit={() => controller.messageEditor.recoveredDrafts.delete(hub.id ?? '')}
      suggestions={!agent && codexActions && scope ? remotePromptSuggestion(state, controller.suggestNextPrompt,
        { scope, storage: Storage }) : undefined}
      browserAnnotationMode={acceptBrowserAnnotation && selected && !hub.archived
        ? state.mode : undefined}
      downloadAttachmentMode={acceptDownload && selected && !hub.archived ? state.mode : undefined}
      incomingMode={active && selected && incoming && !hub.archived ? state.mode : undefined}
      loadComputers={controller.loadRemoteComputers}
      sshProfiles={controller.guiTools.terminal.ssh.profiles}
      dictation={controller.dictation}
      projectPicker={!agent && <ChatProjectSwitch state={state} controller={controller} active={active && foreground}
        pickerActive={active} workspace={hub.workspace} cli={cli} />} connection={connection}
      goals={!agent && codexActions ? controller.goals : undefined}
      goal={!agent && codexActions && state.selected ? state.goals?.[state.selected.id] : null}
      goalBusy={state.goalBusy}
      contextSettings={controller.contextSettings}
      readUsage={controller.readUsage} usageActive={active && foreground && ready}
      readConversationMetrics={controller.readConversationMetrics}
      loadCatalog={controller.loadComposerCatalog} loadFiles={controller.loadProjectFiles}
      loadConversations={controller.searchThreads}
      catalog={catalog}
      compactReason={compactUnavailableReason(state)} compacting={!!state.compacting
        && state.compacting === state.selected?.id} compact={controller.compact}
      settingsError={hub.settingsError} active={active}
      upload={state.upload} reconnecting={state.mode === 'connecting' || state.mode === 'offline'}
      />
  </PresentationLinks.Provider></WorkspaceLaunchersContext.Provider>;
}
