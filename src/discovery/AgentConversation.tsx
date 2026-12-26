import { randomUUID } from 'expo-crypto';
import { useEffect } from 'react';
import type { AgentView } from '../../vendor/shared/chat/discovery/agentContext';
import { ChatFileReferencesProvider } from '../../vendor/shared/chat/ChatFileReferences';
import { DraftSession } from '../../vendor/shared/chat/useScopedDraft';
import { CliGuiProvider } from '../../vendor/shared/cli-gui/context';
import { useRemoteAgentHub } from '../../vendor/shared/cli-gui/useRemoteAgentHub';
import { ChatUsageContext } from '../../vendor/shared/remote-chat/ChatUsageContext';
import { useChatUsage } from '../../vendor/shared/remote-chat/client/useChatUsage';
import { visibleChatError } from '../../vendor/shared/remote-chat/chatError';
import { HOST_KEYRING_REQUIRED } from '../../vendor/shared/remote-chat/connectionErrors';
import type { ChatComputer } from '../../vendor/shared/remote-chat/devices';
import { ChatConversation } from '../chat/ChatConversation';
import { ChatOverlay } from '../chat/ChatOverlay';
import { ChatQuotesProvider } from '../chat/ChatQuotes';
import { useChat } from '../chat/useChat';
import { t } from '../i18n';
import type { AuthSession, RemoteDevice } from '../types';

interface Props { session: AuthSession; view: AgentView; device: RemoteDevice; phone?: ChatComputer }

export function AgentConversation({ session, device, view, phone }: Props) {
  const chat = useChat(session, device.deviceId, view.active, {
    selected: true, drafts: view.session.drafts, phone, documentChat: true,
  });
  return <CliGuiProvider phone={phone} transport={chat.controller.cliGui} createMessageId={randomUUID} enabled={false}>
    <DraftSession.Provider value={view.session.drafts}>
      <Conversation chat={chat} view={view} device={device} phone={phone} />
    </DraftSession.Provider>
  </CliGuiProvider>;
}

function Conversation({ chat, view, device, phone }: Omit<Props, 'session'> & { chat: ReturnType<typeof useChat> }) {
  const { controller, state, foreground } = chat;
  const active = view.active && foreground;
  const hub = useRemoteAgentHub(state, controller, view);
  const usage = useChatUsage(controller.readUsage, active && state.ready, hub.codexId);
  const error = state.error === HOST_KEYRING_REQUIRED
    ? t('client.keyring.remoteNamed', { name: device.name }) : visibleChatError(state.error, state);
  useEffect(() => controller.setViewing(active), [controller, active]);
  return <ChatUsageContext.Provider value={{ ...usage, visible: foreground }}>
    <ChatFileReferencesProvider enabled={active && !hub.archived}>
      <ChatQuotesProvider active={active} scope={hub.draftScope ?? hub.id} enabled={active && !hub.archived}>
        <ChatOverlay>
          <ChatConversation chat={chat} hub={hub} agent={view} selected active={active}
            fileDeviceId={phone?.deviceId ?? device.deviceId} device={device} error={error}
            tools={null} drawer={false} openDrawer={() => {}}
            swipe={{ enabled: false, panHandlers: {}, cancel: () => {} }}
            connection={{ client: controller.guiAccounts, images: controller.guiTools.settings.images,
              deviceName: device.name, chooseDevice: () => {} }} />
        </ChatOverlay>
      </ChatQuotesProvider>
    </ChatFileReferencesProvider>
  </ChatUsageContext.Provider>;
}
