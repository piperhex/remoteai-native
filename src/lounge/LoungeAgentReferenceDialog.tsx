import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAgentReference, type AgentReferenceDialogProps } from '../../vendor/shared/lounge/useAgentReference';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t } from '../i18n';
import { textMetrics } from '../theme/text';
import { createLoungeStyles, useLoungeColor } from './theme';
import { useLoungeStyles } from './styles';

export function LoungeAgentReferenceDialog(props: AgentReferenceDialogProps) {
  const model = useAgentReference(props);
  const shared = useLoungeStyles();
  const styles = useStyles();
  const color = useLoungeColor();
  const title = t('client.discovery.referenceInAgentHub');
  return <View style={shared.overlay}>
    <View accessibilityViewIsModal style={[shared.dialog, styles.dialog]}>
      <IndicatorScrollView label={title} thumbColor={color('#838892', 'muted')}>
        <View style={styles.body}>
          <Text accessibilityRole="header" style={shared.title}>{title}</Text>
          <View style={styles.quote}>
            <Text style={[styles.bodyText, styles.target]}>{model.target}</Text>
            <Text numberOfLines={2} style={[styles.bodyText, styles.preview]}>{model.sender} · {model.preview}</Text>
          </View>
          <Text style={styles.bodyText}>{model.access}</Text>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: model.allowSend }}
            accessibilityLabel={t('client.lounge.agentSend')} style={styles.check}
            onPress={() => model.setAllowSend(!model.allowSend)}>
            <Ionicons name={model.allowSend ? 'checkbox' : 'square-outline'} size={19} accessible={false}
              color={model.allowSend ? color('#456c96', 'info') : color('#687c89', 'muted')} />
            <Text style={styles.bodyText}>{t('client.lounge.agentSend')}</Text>
          </Pressable>
          <View style={shared.actions}>
            <Pressable accessibilityRole="button" style={[styles.action, styles.cancel]} onPress={props.close}>
              <Text style={styles.bodyText}>{t('client.lounge.cancel')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.action, styles.primary]}
              disabled={model.busy} onPress={model.add}>
              <Text style={[styles.bodyText, styles.primaryText]}>{t('client.lounge.agentAddReference')}</Text>
            </Pressable>
          </View>
        </View>
      </IndicatorScrollView>
    </View>
  </View>;
}

const useStyles = createLoungeStyles(color => ({
  dialog: { padding: 0 },
  body: { paddingHorizontal: 20, paddingVertical: 16, gap: 12 },
  bodyText: { ...textMetrics(14, 22), color: color('#202b33', 'ink'), flexShrink: 1 },
  quote: { paddingVertical: 9, paddingHorizontal: 12, gap: 3, borderRadius: 6,
    borderLeftWidth: 3, borderLeftColor: color('#456c96', 'info'), backgroundColor: color('#f5f7f8', 'canvas') },
  target: { fontWeight: '600' },
  preview: { color: color('#687c89', 'muted') },
  check: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 6 },
  cancel: { borderWidth: 1, borderColor: color('#d5dfe6', 'border') },
  primary: { backgroundColor: color('#456c96', 'info') },
  primaryText: { color: color('#fff', 'surface') },
}));
