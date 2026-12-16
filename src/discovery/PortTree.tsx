import { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated, Pressable, Text, View } from 'react-native';
import type { PortGroup, PortProcess } from '../../vendor/shared/port-manager/tree';
import type { PortManager } from '../../vendor/shared/port-manager/usePortManager';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { t } from '../i18n';
import { usePortStyles } from './portStyles';

function ProcessRow({ process, manager }: { process: PortProcess; manager: PortManager }) {
  const styles = usePortStyles();
  const name = process.name || t('client.portManager.unknown');
  const pid = process.pid || '—';
  return <View style={styles.process}>
    <View style={styles.connector} />
    <View style={styles.summary}>
      <View style={styles.binding}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{t('client.portManager.pid')} {pid}</Text>
      </View>
      {process.bindings.map(binding => <View key={binding.state} style={styles.binding}>
        <Text style={[styles.tcp, binding.protocol === 'UDP' && styles.udp]}>{binding.protocol}</Text>
        {binding.addresses.map(address => <Text key={address} style={styles.meta}>{address}</Text>)}
        <Text style={styles.meta}>{t(binding.state)}</Text>
      </View>)}
    </View>
    {process.target ? <Pressable accessibilityRole="button" disabled={!!manager.busy}
      accessibilityLabel={t('client.portManager.endLabel', { name, pid })} onPress={() => manager.select(process)}
      style={({ pressed }) => [styles.action, (pressed || !!manager.busy) && styles.pressed]}>
      <Text style={styles.end}>{t('client.portManager.end')}</Text>
    </Pressable> : <View style={styles.action}>
      <Text style={styles.secondary}>{t('client.portManager.protected')}</Text>
    </View>}
  </View>;
}

function PortRow({ group, manager }: { group: PortGroup; manager: PortManager }) {
  const styles = usePortStyles();
  const { port, processes } = group;
  const expanded = manager.expanded(port);
  const names = [...new Set(processes.map(process => process.name || t('client.portManager.unknown')))];
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={t('client.portManager.port', { port })} onPress={() => manager.toggle(port)}
      style={({ pressed }) => [styles.port, pressed && styles.pressed]}>
      <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={18} color={styles.meta.color} />
      <Text style={styles.number}>{port}</Text>
      <Text style={styles.count}>{processes.length}</Text>
      <View style={styles.summary}>{!expanded &&
        <Text numberOfLines={1} style={styles.primary}>{names.join(', ')}</Text>}</View>
      {group.protocols.map(protocol => <View key={protocol}
        style={[styles.badge, protocol === 'UDP' && styles.udpBadge]}>
        <Text style={[styles.tcp, protocol === 'UDP' && styles.udp]}>{protocol}</Text>
      </View>)}
    </Pressable>
    {expanded && processes.map(process => <ProcessRow key={process.pid} process={process} manager={manager} />)}
  </View>;
}

/** Virtualize by port so large socket tables do not mount all processes at once. */
export function PortTree({ manager }: { manager: PortManager }) {
  const styles = usePortStyles();
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: true });
  return <View style={styles.page} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList data={manager.groups} keyExtractor={group => String(group.port)}
      accessibilityLabel={t('client.portManager.title')} showsVerticalScrollIndicator={false}
      onScroll={scroll} scrollEventThrottle={16} onContentSizeChange={(_, height) => setContent(height)}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      renderItem={({ item }) => <PortRow group={item} manager={manager} />} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.meta.color} />
  </View>;
}
