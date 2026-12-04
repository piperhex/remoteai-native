import Feather from '@expo/vector-icons/Feather';
import { Keyboard, Pressable, Text, View } from 'react-native';
import { useProjectBranch, type ProjectBranchProps } from '../../vendor/shared/remote-chat/client/useProjectBranch';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset } from '../components/SheetScrollView';
import { displayError, t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export function ChatProjectBranch(props: ProjectBranchProps & { maxWidth: number }) {
  const picker = useProjectBranch(props);
  const styles = useStyles();
  if (!picker.status && !picker.open) return null;
  const title = t('client.git.switchBranch');
  const current = picker.status?.branch ?? t('client.git.detachedHead');
  return <>
    {picker.status && <Pressable accessibilityRole="button" accessibilityLabel={`${title} · ${current}`}
      accessibilityState={{ expanded: picker.open, disabled: picker.disabled }} disabled={picker.disabled}
      style={[styles.trigger, { maxWidth: props.maxWidth }, picker.disabled && styles.disabled]}
      onPress={() => { Keyboard.dismiss(); picker.show(); }}>
      <Feather name="git-branch" size={16} color={styles.label.color} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.label}>{current}</Text>
      <Feather name="chevron-down" size={14} color={styles.label.color} />
    </Pressable>}
    {picker.open && <BottomSheet visible fullWidthContent title={title} onClose={picker.close}>
      <IndicatorScrollView label={title} thumbColor={styles.label.color}>
        <SheetInset>
          {picker.status?.branches.map(item => {
            const selected = item.name === picker.status?.branch;
            const locked = picker.disabled || item.occupied || selected;
            return <Pressable key={item.name} accessibilityRole="button" disabled={locked} accessibilityLabel={item.name}
              accessibilityHint={item.occupied ? t('client.git.usedByAnotherWorktree') : undefined}
              accessibilityState={{ selected, disabled: locked }} onPress={() => void picker.choose(item.name)}
              style={[styles.option, selected && styles.selected, item.occupied && styles.disabled]}>
              <Feather name="git-branch" size={18} color={styles.label.color} />
              <View style={styles.details}><Text numberOfLines={1} ellipsizeMode="tail"
                style={styles.name}>{item.name}</Text>
                {item.occupied && <Text style={styles.label}>{t('client.git.usedByAnotherWorktree')}</Text>}</View>
              {selected && <Feather name="check" size={18} color={styles.check.color} />}
            </Pressable>;
          })}
          {picker.status && !picker.status.branches.length && <Text style={styles.label}>
            {t('client.workspaceActions.noBranchesYet')}</Text>}
          {!!picker.error && <Text accessibilityRole="alert" style={styles.error}>{displayError(picker.error)}</Text>}
        </SheetInset>
      </IndicatorScrollView>
    </BottomSheet>}
  </>;
}

const useStyles = createThemedStyles(color => ({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 7,
    minHeight: 36, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10 },
  label: { flexShrink: 1, color: color('#6f8177', 'muted'), ...textMetrics(13, 20) },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 10, borderRadius: 10 },
  selected: { backgroundColor: color('#e6f8f1', 'canvas') },
  details: { flex: 1, minWidth: 0 },
  name: { color: color('#13231c', 'ink'), ...textMetrics(14, 22), fontWeight: '600' },
  check: { color: color('#14806f', 'accent') },
  error: { color: color('#c84f47', 'danger'), ...textMetrics(13, 20) },
  disabled: { opacity: .5 },
}));
