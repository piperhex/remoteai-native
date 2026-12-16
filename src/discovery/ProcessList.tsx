import { useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import type { PortProcess } from '../../vendor/shared/port-manager/processes';
import type { PortManager } from '../../vendor/shared/port-manager/usePortManager';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { t } from '../i18n';
import { usePortStyles } from './portStyles';

function ProcessRow({ process, manager }: { process: PortProcess; manager: PortManager }) {
  const styles = usePortStyles();
  const name = process.name || t('client.portManager.unknown');
  const pid = process.pid || '—';
  const udp = process.protocol === 'UDP';
  return <View style={styles.process}>
    <View style={styles.summary}>
      <View style={styles.binding}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{t('client.portManager.pid')} {pid}</Text>
      </View>
      <View style={styles.binding}>
        {process.addresses.map(address => <Text key={address} style={styles.meta}>{address}</Text>)}
        <Text style={styles.meta}>{t(process.state)}</Text>
      </View>
    </View>
    <View style={styles.port}>
      <Text style={styles.number} accessibilityLabel={t('client.portManager.port', { port: process.port })}>
        {process.port}
      </Text>
      <View style={[styles.badge, udp && styles.udpBadge]}>
        <Text style={[styles.tcp, udp && styles.udp]}>{process.protocol}</Text>
      </View>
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

export function ProcessList({ manager }: { manager: PortManager }) {
  const styles = usePortStyles();
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], { useNativeDriver: true });
  return <>
    <View style={styles.columns}>
      <Text style={[styles.label, styles.summary]}>{t('client.portManager.owner')}</Text>
      <Text style={[styles.label, styles.port]}>{t('client.portManager.portNumber')}</Text>
      <Text style={[styles.label, styles.actionLabel]}>{t('client.portManager.actions')}</Text>
    </View>
    <View style={styles.page} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
      <Animated.FlatList data={manager.processes} keyExtractor={item => item.key}
        accessibilityLabel={t('client.portManager.title')} showsVerticalScrollIndicator={false}
        onScroll={scroll} scrollEventThrottle={16} onContentSizeChange={(_, height) => setContent(height)}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        renderItem={({ item }) => <ProcessRow process={item} manager={manager} />} />
      <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.meta.color} />
    </View>
  </>;
}
