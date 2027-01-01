import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Item, Turn } from '../../../vendor/shared/conversation/types';
import { processText, sideActivity, useSideProcess } from '../../../vendor/shared/conversation/sideChat/process';
import { t } from '../../i18n';
import { ChatActivityLabel } from '../ChatActivityLabel';
import { ChatToolContent } from '../ChatToolContent';
import { ChatMarkdown } from '../Markdown';
import { useSideStyles } from './styles';

const icons: Record<string, React.ComponentProps<typeof Ionicons>['name']> = {
  commandExecution: 'terminal-outline', fileChange: 'create-outline', imageView: 'image-outline',
};

function Activity({ item, inspect }: { item: Item; inspect: () => void }) {
  const styles = useSideStyles();
  const [expanded, setExpanded] = useState(false);
  const { title, failed, expandable } = sideActivity(item, t);
  const label = <ChatActivityLabel text={title} failed={failed} icon={icons[item.type] ?? 'construct-outline'}
    active={item.status === 'inProgress'} />;
  if (!expandable) return <View style={styles.activity}>{label}</View>;
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded }}
      style={styles.activity} onPress={() => {
        inspect();
        setExpanded(!expanded);
      }}>
      {label}
      <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={15} color={styles.muted.color} />
    </Pressable>
    {expanded && <View style={styles.detail}><ChatToolContent item={item} /></View>}
  </View>;
}

export function SideChatProcess({ items, turn, onInspect }: { items: Item[]; turn: Turn; onInspect: () => void }) {
  const styles = useSideStyles();
  const process = useSideProcess(items, turn);
  if (process.standalone) return <Activity item={items[0]} inspect={onInspect} />;
  const inspect = () => { onInspect(); process.inspect(); };
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: process.expanded }}
      accessibilityLabel={t('client.chat.viewActivityActions', { value1: items.length })}
      style={styles.activity} onPress={() => { onInspect(); process.toggle(); }}>
      <Text style={styles.meta}>{t(process.running ? 'client.chat.working' : 'client.chat.activity')}</Text>
      <Text style={styles.count}>{items.length}</Text>
      {process.failed && <Ionicons name="alert-circle-outline" size={15} color={styles.error.color}
        accessibilityLabel={t('client.taskReview.failed')} />}
      <Ionicons name={process.expanded ? 'chevron-down' : 'chevron-forward'} size={15} color={styles.muted.color} />
    </Pressable>
    {process.expanded && <View style={styles.steps}>
      {items.map(item => {
        const text = processText(item);
        return text ? <ChatMarkdown key={item.id} text={text} tone="process" />
          : <Activity key={item.id} item={item} inspect={inspect} />;
      })}
    </View>}
  </View>;
}
