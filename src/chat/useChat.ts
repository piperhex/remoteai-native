import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ChatTarget } from '../../vendor/shared/remote-chat/useChatTarget';
import { AppState, DeviceEventEmitter, Platform } from 'react-native';
import type { AuthSession } from '../types';
import { ChatController } from './controller';
import { CHAT_SERVICE_STOPPED } from './backgroundConnection';
import { useChatCatalog } from './useChatCatalog';
import { useActiveChatPolicy } from '../../vendor/shared/remote-chat/useActiveChatPolicy';
import { unreadConversationCount, type SidebarSnapshot } from '../../vendor/shared/remote-chat/sidebar';

function badgeCount(sidebar: SidebarSnapshot) {
  return sidebar.revision < 0 ? undefined : unreadConversationCount(sidebar);
}

// Android pauses Fabric mounting while the connection keeps receiving events. Keep the
// last rendered snapshot stable so returning doesn't replay every intermediate layout.
function backgroundSnapshot(read: ChatController['snapshot']) {
  let published = read();
  let sidebar = published.sidebar;
  let unread = badgeCount(sidebar);
  return () => {
    const next = read();
    const count = sidebar === next.sidebar ? unread : badgeCount(next.sidebar);
    if (count !== unread || next.mode !== published.mode || next.ready !== published.ready
      || next.connectionIssue !== published.connectionIssue) {
      // Connection bindings and launcher badges must still update without opening chat.
      published = next;
    }
    sidebar = next.sidebar;
    unread = count;
    return published;
  };
}

export function useChat(session: AuthSession, deviceId: string, active: boolean,
  options: boolean | ChatTarget = active) {
  const { selected = active, phone, drafts, documentChat } =
    typeof options === 'boolean' ? { selected: options } : options;
  const controller = useMemo(() => new ChatController(session, deviceId, { phone, drafts, documentChat }),
    [session, deviceId, phone?.deviceId, drafts, documentChat]);
  useEffect(() => { if (phone) controller.setPhone(phone); }, [controller, phone]);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const snapshot = useMemo(() => !foreground && Platform.OS === 'android'
    ? backgroundSnapshot(controller.snapshot) : controller.snapshot, [controller, foreground]);
  const state = useSyncExternalStore(controller.subscribe, snapshot);
  useActiveChatPolicy(active, state.mode);
  const catalog = useChatCatalog({ session, deviceId, controller, state });
  // Only a device switch should evict the displayed messages and previews.
  useEffect(() => { controller.setHistoryActive(selected); }, [controller, selected]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setForeground(next === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!deviceId) return;
    controller.start();
    const stopped = DeviceEventEmitter.addListener(CHAT_SERVICE_STOPPED, () => controller.stop());
    const resumed = AppState.addEventListener('change', (next) => {
      if (next !== 'active') { void controller.flushCache(); return; }
      controller.start();
      // Returning to chat should not wait for a background retry's backoff timer.
      controller.connectNow();
    });
    return () => { stopped.remove(); resumed.remove(); controller.stop(); };
  }, [deviceId, controller]);
  useEffect(() => {
    if (active && foreground && deviceId) controller.connectNow();
  }, [active, foreground, deviceId, controller]);
  useEffect(() => {
    if (!active || !foreground || (state.mode !== 'direct' && state.mode !== 'relay')) return;
    void controller.refreshSelected();
  }, [active, foreground, controller, state.mode]);
  return { controller, state, foreground, catalog };
}
