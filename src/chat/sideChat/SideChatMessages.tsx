import { useRef, useState } from 'react';
import { Pressable, Text, View, type ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { itemImageSources } from '../../../vendor/shared/chat/imageSources';
import { messageContent, messageLabel } from '../../../vendor/shared/chat/messageDetails';
import type { Item, Turn } from '../../../vendor/shared/conversation/types';
import type { SideChatControls } from '../../../vendor/shared/conversation/sideChat/useSideChat';
import { requestErrorDetails } from '../../../vendor/shared/conversation/requestError';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { displayText, t } from '../../i18n';
import { ChatImage } from '../ChatImage';
import { ChatApproval } from '../ChatApprovals';
import { ChatMarkdown } from '../Markdown';
import { CopyTextButton } from '../CopyTextButton';
import { useSideStyles } from './styles';

const activityIcons = {
  imageView: 'image-outline', commandExecution: 'terminal-outline', fileChange: 'create-outline',
} as const;

function Message({ item, active }: { item: Item; active: boolean }) {
  const styles = useSideStyles();
  if (item.type === 'userMessage') {
    const text = messageContent(item);
    const images = itemImageSources(item);
    return <>
      {!!images.length && <View style={styles.images}>{images.map((source, index) =>
        <ChatImage key={index} source={source} sent />)}</View>}
      {!!text && <View style={styles.bubble}><Text selectable style={styles.body}>{text}</Text></View>}
    </>;
  }
  if (item.type === 'commandExecution' || item.type === 'imageView' || item.type === 'fileChange') {
    const failed = item.status === 'failed' || item.status === 'declined';
    return <View style={styles.activity}>
      <Ionicons name={activityIcons[item.type]}
        color={styles.muted.color} size={16} />
      <Text style={styles.meta}>{displayText(messageLabel(item))}</Text>
      {failed && <Ionicons name="alert-circle-outline" accessibilityLabel={t('client.taskReview.failed')}
        color={styles.error.color} size={15} />}
      {item.status === 'completed' && <Ionicons name="checkmark" accessibilityLabel={t('client.chat.completed')}
        color={styles.muted.color} size={15} />}
    </View>;
  }
  if (item.type !== 'agentMessage' || !item.text) return null;
  return <View>
    <ChatMarkdown text={item.text} />
    {!active && <View style={styles.row}>
      <CopyTextButton text={item.text} label={t('client.chat.copyReply')} variant="icon" />
    </View>}
  </View>;
}

function Exchange({ turn, active }: { turn: Turn; active: boolean }) {
  const styles = useSideStyles();
  return <View style={styles.exchange}>
    {turn.items.map(item => <Message key={item.id} item={item} active={active} />)}
    {turn.status === 'interrupted' && <Text style={styles.status}>{t('client.chat.stopped')}</Text>}
    {turn.status === 'failed' && <Text style={styles.error} accessibilityRole="alert">
      {turn.error ? requestErrorDetails(turn.error) : t('client.sideChat.sendFailed')}
    </Text>}
  </View>;
}

function Introduction({ hint }: Pick<SideChatControls, 'hint'>) {
  const styles = useSideStyles();
  const [compact, setCompact] = useState(false);
  return <View style={styles.fill} onLayout={event => setCompact(event.nativeEvent.layout.height < 150)}>
    <IndicatorScrollView label={t('client.sideChat.title')} fill thumbColor={styles.muted.color}
      contentContainerStyle={styles.intro}>
      {!compact && <>
        <Ionicons name="chatbubble-ellipses-outline" size={30} color={styles.accent.color} />
        <Text style={styles.heading}>{t('client.sideChat.title')}</Text>
      </>}
      <Text style={styles.hint}>{t(hint)}</Text>
    </IndicatorScrollView>
  </View>;
}

export function SideChatMessages({ chat }: { chat: SideChatControls }) {
  const styles = useSideStyles();
  const scroll = useRef<ScrollView>(null);
  const follow = useRef(true);
  const height = useRef(0);
  const offset = useRef(0);
  const anchor = useRef<number | undefined>(undefined);
  const { messages, older, approvals } = chat.state;
  if (!messages?.turns.length) return <Introduction hint={chat.hint} />;
  const load = async () => {
    if (!older) return;
    const previous = messages.turns[0]?.id;
    anchor.current = height.current - offset.current;
    await chat.session.read(older);
    if (chat.session.snapshot().messages?.turns[0]?.id === previous) anchor.current = undefined;
  };
  return <IndicatorScrollView label={t('client.sideChat.title')} fill scrollRef={scroll}
    thumbColor={styles.muted.color} onScroll={({ nativeEvent }) => {
      offset.current = nativeEvent.contentOffset.y;
      follow.current = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - offset.current < 48;
    }} onContentSizeChange={(_, next) => {
      height.current = next;
      if (anchor.current !== undefined) {
        scroll.current?.scrollTo({ y: Math.max(0, next - anchor.current), animated: false });
        anchor.current = undefined;
      } else if (follow.current) scroll.current?.scrollToEnd({ animated: false });
    }}>
    {older && <Pressable accessibilityRole="button" disabled={chat.busy || !chat.enabled} onPress={() => void load()}>
      <Text style={styles.status}>{t('client.chat.loadEarlierMessages')}</Text>
    </Pressable>}
    {messages.turns.map(turn => <Exchange key={turn.id} turn={turn} active={messages.activeTurn === turn.id} />)}
    {chat.enabled && !!approvals.length && <View style={styles.approvals}>
      {approvals.map(event => <ChatApproval key={event.id} event={event} respond={chat.session.respond} />)}
    </View>}
    {chat.running && !approvals.length && <Text style={styles.status}>{t('client.sideChat.replying')}</Text>}
  </IndicatorScrollView>;
}
