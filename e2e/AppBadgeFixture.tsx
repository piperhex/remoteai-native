import { registerRootComponent } from 'expo';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAppBadge } from '../src/notifications/useAppBadge';
import { useUnreadBadge, useReportChatUnread } from '../vendor/shared/notifications/useUnreadBadge';
import type { LoungeSnapshot } from '../vendor/shared/lounge/types';
import type { ReportChatUnread } from '../vendor/shared/notifications/unreadBadge';
import { textMetrics } from '../src/theme/text';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import '../src/chat/chatNotifications';

setInterfaceLanguage('zh');

function Computer({ report, read }: { report: ReportChatUnread; read: boolean }) {
  useReportChatUnread({ deviceId: 'test-pc', report, sidebar: { revision: read ? 2 : 1, threads: {},
    readState: { first: { turnId: 'one', unread: !read }, second: { turnId: 'two', unread: !read } } } });
  return null;
}

function AppBadgeFixture() {
  const [stage, setStage] = useState(0);
  const lounge: LoungeSnapshot = { status: 'connected', unread: 53, unreadByConversation: {
    '': 50, peer: stage < 2 ? 3 : 0, muted: 7,
  }, mutedConversations: ['muted'], blocked: [], messages: [], contacts: [], conversation: '',
    directAvailable: true, policy: { moderator: false, mutedUntil: null }, historyRevision: 0, historyError: false };
  const badge = useUnreadBadge(stage === 3 ? '' : 'fixture', lounge);
  useAppBadge(badge.count);
  useEffect(() => {
    void Notifications.setNotificationChannelAsync('fixture-download', {
      name: 'Fixture download', importance: Notifications.AndroidImportance.LOW, showBadge: false,
    }).then(() => Notifications.scheduleNotificationAsync({ identifier: 'fixture-download',
      content: { title: 'Fixture download', body: 'Preserve this notification', sticky: true,
        data: { kind: 'fixture-download' } },
      trigger: { channelId: 'fixture-download' } }));
  }, []);
  return <View style={{ flex: 1, padding: 40, paddingTop: 80, gap: 24, backgroundColor: '#f7faf7' }}>
    {stage !== 3 && <Computer report={badge.reportChatUnread} read={stage >= 1} />}
    <Text style={textMetrics(20, 28)}>Badge {badge.count}</Text>
    {['Unread', 'Read chats', 'Read all', 'Sign out'].map((label, index) =>
      <Pressable key={label} accessibilityRole="button" onPress={() => setStage(index)}>
        <Text style={textMetrics(18, 26)}>{label}</Text>
      </Pressable>)}
  </View>;
}

registerRootComponent(AppBadgeFixture);
