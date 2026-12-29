import { t, useLanguage } from '../i18n';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AgentShareContext } from '../incoming/AgentShare';
import { usePagePreview } from '../../vendor/shared/navigation/PageSwipeContext';
import { RetainedView } from '../../vendor/shared/RetainedView';
import { BackHandler, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AuthSession, RemoteDevice } from '../types';
import { useReportAgentHost } from '../discovery/NativeAgent';
import { ChatOverlay } from './ChatOverlay';
import { useRemoteAgentHub } from '../../vendor/shared/cli-gui/useRemoteAgentHub';
import { ChatQuotesProvider } from './ChatQuotes';
import { ChatFileReferencesProvider } from '../../vendor/shared/chat/ChatFileReferences';
import { WebhookDraftContext } from '../../vendor/shared/webhooks/useWebhookDraft';
import { ChatThreads } from './ChatThreads';
import { ChatProfileMenu } from './ChatProfileMenu';
import { ChatUsageContext } from '../../vendor/shared/remote-chat/ChatUsageContext';
import { useChatUsage } from '../../vendor/shared/remote-chat/client/useChatUsage';
import { FilesPage } from '../discovery/FilesPage';
import { PortsPage } from '../discovery/PortsPage';
import { remotePortSource } from '../../vendor/shared/port-manager/protocol';
import { TokenSummaryPage } from '../tokenSummary/TokenSummaryPage';
import { ChatSearch } from './ChatSearch';
import { ChatDrawer, type ChatDrawerMethods } from './ChatDrawer';
import { ChatDevices } from './ChatDevices';
import { visibleChatError } from '../../vendor/shared/remote-chat/chatError';
import { HOST_KEYRING_REQUIRED } from '../../vendor/shared/remote-chat/connectionErrors';
import { ChatTools } from './ChatTools';
import { useChat } from './useChat';
import { useReportChatUnread } from '../../vendor/shared/notifications/useUnreadBadge';
import type { ReportChatUnread } from '../../vendor/shared/notifications/unreadBadge';
import { useRetainedChatDevices } from '../../vendor/shared/remote-chat/useRetainedChatDevices';
import type { MobileSshHosts } from '../../vendor/shared/terminal/useSshDiscovery';
import { useDownloadConnection } from '../downloads/useDownloadConnection';
import { useChatDevice } from './useChatDevice';
import { useOfflineDevices } from './offline/devices';
import { useChatDrawerSwipe } from './useChatDrawerSwipe';
import { useChatBackground } from './useChatBackground';
import { useChatCompletionNotifications, useOpenChatNotification } from './useChatNotifications';
import { notificationId, type ChatNavigationTarget } from './notificationTarget';
import { useStyles } from './styles';
import type { ChatProject, Thread } from './types';
import { randomUUID } from 'expo-crypto';
import { CliGuiProvider, useCliGui } from '../../vendor/shared/cli-gui/context';
import { cliSidebarThread } from '../../vendor/shared/cli-gui/useCliSidebar';
import { chatStorageId, currentPhone, type ChatComputer } from '../../vendor/shared/remote-chat/devices';
import type { ChooseDevice } from '../../vendor/shared/remote-chat/useDeviceMenu';
import { useChatTarget } from '../../vendor/shared/remote-chat/useChatTarget';
import { ChatConnections, useDeviceConnections, useRemoteDeviceConnection }
  from '../../vendor/shared/remote-chat/deviceConnections';
import { DraftSession } from '../../vendor/shared/chat/useScopedDraft';
import { ChatConversation } from './ChatConversation';

interface Props {
  phones?: ChatComputer[]; phone?: ChatComputer;
  reportChatUnread?: ReportChatUnread;
  session: AuthSession; devices: RemoteDevice[]; devicesLoaded: boolean; active: boolean;
  notification: ChatNavigationTarget | null; notificationError: string;
  notificationHandled: (id: string) => void;
  filesBack?: () => void;
  portsBack?: () => void;
  onFilesReferenced?: () => void;
  tokenSummary: boolean; closeTokenSummary: () => void;
  openAccounts?: () => void;
  deviceDesktop?: { deviceId: string; close: () => void };
  sshHosts?: Pick<MobileSshHosts, 'report' | 'requestedId'>;
  acceptBrowserAnnotation?: boolean;
  acceptDownload?: boolean;
}

export function ChatPage(props: Props) {
  const styles = useStyles();
  const preview = usePagePreview() === 'chat';
  useLanguage();
  const { session, active, notification, notificationError, notificationHandled } = props;
  const devices = useOfflineDevices(session, props.devices, props.devicesLoaded);
  const { device, chooseDevice: selectDevice, phone: chosen, disconnect: deselect } = useChatDevice({ session, devices,
    devicesLoaded: props.devicesLoaded, requestedDeviceId: notification?.deviceId });
  const scope = JSON.stringify([session.baseUrl, session.email]);
  const links = useDeviceConnections(scope, devices);
  const { chats: retained, release } = useRetainedChatDevices({ scope, devices, selectedId: device?.deviceId,
    requestedId: props.deviceDesktop?.deviceId ?? props.sshHosts?.requestedId });
  const chats = device ? retained : [...retained, undefined];
  const backgroundError = useChatBackground(retained.length > 0);
  const phone = currentPhone(props.phones ?? [], chosen);
  useReportAgentHost(device, phone);
  const disconnect = (id: string) => {
    if (id === device?.deviceId) deselect();
    if (notification?.deviceId === id) notificationHandled(notificationId(notification));
    if (props.deviceDesktop?.deviceId === id) props.deviceDesktop.close();
    release(id);
  };
  const chooseDevice: ChooseDevice = (id, target) => {
    if (target && (!devices.some(item => item.deviceId === id && item.online)
      || !props.phones?.some(item => item.deviceId === target.deviceId))) return;
    if (notification) notificationHandled(notificationId(notification));
    selectDevice(id, target);
  };
  return <View style={[styles.page, !active && !preview && styles.hidden]}>
    {notification && devices.length > 0 && !device && <Text style={styles.error}>
      {t(notification.kind === 'webhook' ? 'client.webhooks.forwardOffline'
        : 'client.mobile.theComputerForThisNotificationIsUnavailableChooseAnother')}</Text>}
    {!!backgroundError && <Text accessibilityRole="alert" style={styles.error}>{backgroundError}</Text>}
    {!!notificationError && <Pressable accessibilityRole="button" accessibilityLabel={t("client.mobile.openNotificationSettings")}
      onPress={() => { void Linking.openSettings(); }}><Text style={styles.error}>{notificationError}</Text></Pressable>}
    <ChatConnections.Provider value={links}>
    {chats.map(chatDevice => {
      const selected = chatDevice?.deviceId === device?.deviceId;
      return <View key={JSON.stringify([scope, chatDevice?.deviceId])}
        style={[styles.fill, !selected && styles.hidden]}>
        <ConnectedChat {...props} phone={phone} device={chatDevice} devices={devices} selected={selected}
          active={active && selected} chooseDevice={chooseDevice} disconnect={disconnect} />
      </View>;
    })}
    </ChatConnections.Provider>
  </View>;
}

type ConnectedProps = Props & {
  disconnect: (deviceId: string) => void;
  device?: RemoteDevice; selected: boolean; chooseDevice: ChooseDevice;
};

function ConnectedChat(props: ConnectedProps) {
  const target = useChatTarget(props.selected, props.phone, props.device?.deviceId);
  const { phone } = target;
  const chat = useChat(props.session, props.device?.deviceId ?? '', props.active, target);
  const hostId = props.device?.deviceId ?? '';
  const reportHost = props.sshHosts?.report;
  useEffect(() => {
    if (!reportHost || !hostId) return;
    reportHost(hostId, { client: chat.controller.guiTools.terminal, ready: chat.state.ready,
      error: chat.state.connectionIssue });
    return () => reportHost(hostId);
  }, [reportHost, hostId, chat.controller, chat.state.ready, chat.state.connectionIssue]);
  useRemoteDeviceConnection({ hostId, mode: chat.state.mode, target, disconnect: () => props.disconnect(hostId),
    chooseHost: () => props.chooseDevice(hostId) });
  useReportChatUnread({ deviceId: props.device?.deviceId ?? '', sidebar: chat.state.sidebar,
    report: props.reportChatUnread });
  return <CliGuiProvider key={phone?.deviceId ?? ''} phone={phone} transport={chat.controller.cliGui}
    createMessageId={randomUUID}
    enabled={chat.state.ready && props.active && chat.foreground && !props.tokenSummary && !props.filesBack
      && !props.portsBack}>
    <DraftSession.Provider value={target.drafts}>
      <ConnectedChatContent {...props} phone={phone} chat={chat} />
    </DraftSession.Provider>
  </CliGuiProvider>;
}

function ConnectedChatContent({ session, device, devices, phones, phone, selected, active: pageActive,
  acceptDownload, acceptBrowserAnnotation, chooseDevice, notification,
  notificationHandled, filesBack, portsBack, onFilesReferenced, tokenSummary, closeTokenSummary, openAccounts,
  deviceDesktop, chat }: ConnectedProps & {
  chat: ReturnType<typeof useChat>;
}) {
  const styles = useStyles();
  useLanguage();
  const active = pageActive && !tokenSummary && !filesBack && !portsBack;
  const insets = useSafeAreaInsets();
  const { state, controller, foreground } = chat;
  const deviceName = phone && device
    ? t('client.phoneChat.via', { phone: phone.name, computer: device.name }) : device?.name;
  const cli = useCliGui()!;
  const hub = useRemoteAgentHub(state, controller);
  const usage = useChatUsage(controller.readUsage, active && foreground && state.ready,
    hub.external ? undefined : hub.codexId);
  useDownloadConnection({ session, deviceId: device?.deviceId ?? '', deviceName: device?.name ?? '', controller,
    enabled: selected });
  useChatCompletionNotifications(controller, session, device?.deviceId ?? '');
  const target = selected && !phone && notification?.deviceId === device?.deviceId ? notification : null;
  const draft = useOpenChatNotification({ controller, target,
    ready: state.ready, sending: state.sending || cli.state.busy, handled: notificationHandled });
  const [drawer, setDrawer] = useState(false);
  const [drawerMoving, setDrawerMoving] = useState(false);
  const drawerRef = useRef<ChatDrawerMethods>(null);
  const afterClose = useRef<(() => void) | undefined>(undefined);
  const [pickingDevice, setPickingDevice] = useState(false);
  const [searching, setSearching] = useState(false);
  const incoming = useContext(AgentShareContext);
  useEffect(() => {
    if (!incoming || !active || !selected) return;
    drawerRef.current?.closeDrawer(); setSearching(false);
  }, [incoming, active, selected]);
  useEffect(() => {
    if (!target) return;
    cli.controller.showCodex();
    if (target.kind === 'webhook' && target.draft && !target.threadId) {
      cli.controller.newConversation(target.draft.cwd);
    }
    afterClose.current = undefined;
    drawerRef.current?.closeDrawer(); setPickingDevice(false); setSearching(false);
  }, [target, cli.controller]);
  const ready = state.ready;
  const error = state.error === HOST_KEYRING_REQUIRED && device?.name
    ? t('client.keyring.remoteNamed', { name: device.name }) : visibleChatError(state.error, state);
  const running = hub.composer.running;
  const openDrawer = useCallback(() => { Keyboard.dismiss(); setDrawer(true); drawerRef.current?.openDrawer(); }, []);
  const drawerSwipe = useChatDrawerSwipe(active && !drawer && !pickingDevice && !searching,
    openAccounts);
  const closeDrawer = (action?: () => void) => { afterClose.current = action; drawerRef.current?.closeDrawer(); };
  const closed = useCallback(() => {
    setDrawer(false);
    setDrawerMoving(false);
    const action = afterClose.current;
    afterClose.current = undefined;
    action?.();
  }, []);
  const newChat = (project?: ChatProject) => {
    if (state.sending || cli.state.busy) return;
    closeDrawer(() => {
      cli.controller.newConversation(project?.cwd);
      controller.back(project);
    });
  };
  const selectThread = (thread: Thread) => {
    const session = cli.state.sessions.find(entry => cliSidebarThread(entry).id === thread.id);
    if (session) cli.controller.open(session);
    else { cli.controller.showCodex(); void controller.select(thread); }
  };
  useEffect(() => {
    controller.setViewing(active && foreground && !drawer && !drawerMoving && !pickingDevice && !searching);
  }, [active, foreground, drawer, drawerMoving, pickingDevice, searching, controller]);
  useEffect(() => {
    if (active) return;
    afterClose.current = undefined;
    drawerRef.current?.closeDrawer(); setPickingDevice(false); setSearching(false);
  }, [active]);
  useEffect(() => {
    if (!active || pickingDevice || (!drawer && !drawerMoving && !hub.id)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drawer || drawerMoving) closeDrawer();
      else if (!state.sending && !cli.state.busy) {
        cli.controller.newConversation(); controller.back();
      }
      return true;
    });
    return () => subscription.remove();
  }, [active, drawer, drawerMoving, pickingDevice, state.selected?.id, state.sending, controller,
    hub.id, cli.state.busy, cli.controller]);
  return <>
  {portsBack && pageActive && <PortsPage device={device} devices={devices} chooseDevice={chooseDevice}
    source={remotePortSource(device, state, controller.guiTools.ports)} onBack={portsBack} />}
  <RetainedView active={pageActive && !!filesBack}>
    <FilesPage device={device} devices={devices} chooseDevice={chooseDevice}
      client={controller.guiTools.projectBrowser} onReferenced={() => (onFilesReferenced ?? filesBack)?.()}
      ready={!!device?.online && ready} load={controller.loadProjectDirectories} onBack={() => filesBack?.()} />
  </RetainedView>
  {tokenSummary && pageActive && <TokenSummaryPage read={controller.readTokenSummary} ready={ready}
    scope={JSON.stringify([session.baseUrl, session.email, device?.deviceId ?? ''])}
    foreground={foreground} deviceName={device?.name} onBack={closeTokenSummary} />}
  <View style={[styles.fill, (tokenSummary || !!filesBack || !!portsBack) && styles.hidden]}>
  <ChatUsageContext.Provider value={{ ...usage, visible: foreground, concurrent: hub.external ? undefined : usage.concurrent }}>
  <WebhookDraftContext.Provider value={phone ? undefined : draft}>
  <ChatFileReferencesProvider enabled={active && !hub.archived}>
  <ChatQuotesProvider active={active} scope={hub.draftScope ?? hub.id}
    enabled={(active || !!acceptBrowserAnnotation && selected) && !hub.archived}>
  <ChatDrawer ref={drawerRef} enabled={active && !pickingDevice}
    onOpen={() => { setDrawer(true); setDrawerMoving(false); }}
    onMoving={() => setDrawerMoving(true)} onClose={closed}
    navigation={<ChatThreads state={state} controller={controller} newChat={newChat} active={active}
      openSearch={() => setSearching(true)}
      profileMenu={<ChatProfileMenu client={controller.guiAccounts} deviceName={deviceName} email={session.email}
        guiTools={controller.guiTools}
        running={state.sending || running || Object.values(state.sidebar.threads).some(thread => thread.running)}
        chooseDevice={() => closeDrawer(() => setPickingDevice(true))}
        ready={ready} active={active && foreground && drawer && !searching} />}
      select={(thread) => closeDrawer(() => selectThread(thread))} />}>
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      // The drawer resets local Y to zero; iOS keyboard coordinates still include the top safe area.
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}>
    <ChatOverlay>
    <ChatConversation chat={chat} hub={hub} active={active} selected={selected} error={error}
      fileDeviceId={phone?.deviceId ?? device?.deviceId}
      device={device && deviceName ? { ...device, name: deviceName } : device} openDrawer={openDrawer} drawer={drawer}
      tools={<ChatTools client={controller.guiTools} downloads={controller.downloads} sideChat={hub.sideChat}
        closeDeviceDesktop={deviceDesktop && deviceDesktop.deviceId === device?.deviceId
          ? deviceDesktop.close : undefined}
        active={active} foreground={foreground} connected={ready}
        scope={JSON.stringify([session.baseUrl, session.email, device?.deviceId ?? ''])}
        session={session} deviceName={device?.name} cwd={hub.cwd} />}
      acceptBrowserAnnotation={acceptBrowserAnnotation} acceptDownload={acceptDownload} incoming={!!device}
      scope={chatStorageId(JSON.stringify([session.baseUrl, session.email, device?.deviceId]), phone)}
      swipe={{ enabled: active && !pickingDevice && !searching, ...drawerSwipe }}
      connection={{ client: controller.guiAccounts, images: controller.guiTools.settings.images,
        deviceName, chooseDevice: () => setPickingDevice(true) }} />
    {active && pickingDevice && <ChatDevices agentHub devices={devices} phones={phones} phone={phone}
      onClose={() => setPickingDevice(false)}
      choose={(id, target) => { chooseDevice(id, target); setPickingDevice(false); }} />}
    {searching && active && <ChatSearch state={state} controller={controller} onClose={() => setSearching(false)}
      select={(thread) => { setSearching(false); closeDrawer(() => selectThread(thread)); }} />}
    </ChatOverlay>
  </KeyboardAvoidingView></ChatDrawer></ChatQuotesProvider></ChatFileReferencesProvider>
  </WebhookDraftContext.Provider>
  </ChatUsageContext.Provider></View></>;
}
