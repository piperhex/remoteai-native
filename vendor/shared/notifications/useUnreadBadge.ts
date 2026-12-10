import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { LoungeSnapshot } from '../lounge/types';
import type { SidebarSnapshot } from '../remote-chat/sidebar';
import { ChatUnreadCounts, chatUnreadCount, directUnreadCount, type ReportChatUnread } from './unreadBadge';

export function useUnreadBadge(scope: string, lounge: LoungeSnapshot, mailUnread = 0) {
  const chats = useMemo(() => new ChatUnreadCounts(), [scope]);
  const unread = useSyncExternalStore(chats.subscribe, chats.snapshot);
  return { count: scope ? unread + directUnreadCount(lounge) + mailUnread : 0, reportChatUnread: chats.report };
}

export function useReportChatUnread({ deviceId, sidebar, report }: {
  deviceId: string; sidebar: SidebarSnapshot; report?: ReportChatUnread;
}) {
  useEffect(() => {
    // A connecting/reconnecting controller has no authoritative receipts yet.
    if (sidebar.revision >= 0) report?.(deviceId, chatUnreadCount(sidebar));
  }, [deviceId, sidebar, report]);
  useEffect(() => () => { report?.(deviceId); }, [deviceId, report]);
}
