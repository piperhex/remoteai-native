import Feather from '@expo/vector-icons/Feather';
import { Keyboard, Pressable, Text, View } from 'react-native';
import { useProjectBranch, type ProjectBranchProps } from '../../vendor/shared/remote-chat/client/useProjectBranch';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { displayError, t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export function ChatProjectBranch(props: ProjectBranchProps & { maxWidth: number }) {
  const picker = useProjectBranch(props);
  const styles = useStyles();
  if (!picker.status && !picker.open) return null;
  const title = t('client.git.switchBranch');
  const current = picker.status?.branch ?? t('client.git.detachedHead');
  const option = ({ item, key, disabled, selected, destination, choose }: typeof picker.local[number]) =>
    <Pressable key={key} accessibilityRole="button" disabled={disabled} accessibilityLabel={item.name}
      accessibilityHint={item.occupied ? t('client.git.usedByAnotherWorktree') : undefined}
      accessibilityState={{ selected, disabled }} onPress={choose}
      style={[styles.option, selected && styles.selected, disabled && !selected && styles.disabled]}>
      <Feather name={'reference' in item ? 'cloud' : 'git-branch'} size={18} color={styles.label.color} />
      <View style={styles.details}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.name}>{item.name}</Text>
        {'reference' in item && <Text style={styles.label}>
          {t(destination)}{' · '}{item.localBranch}
        </Text>}
        {item.occupied && <Text style={styles.label}>{t('client.git.usedByAnotherWorktree')}</Text>}
      </View>
      {selected && <Feather name="check" size={18} color={styles.check.color} />}
    </Pressable>;
  const fetch = picker.fetch && <Pressable accessibilityRole="button" accessibilityLabel={t('client.git.fetch')}
    onPress={picker.fetch} disabled={picker.disabled} style={[styles.fetch, picker.disabled && styles.disabled]}>
    <Feather name="refresh-cw" size={18} color={styles.label.color} />
  </Pressable>;
  return <>
    {picker.status && <Pressable accessibilityRole="button" accessibilityLabel={`${title} · ${current}`}
      accessibilityHint={props.projectRunning ? t('client.chatReliability.thisFolderIsBusyWaitForTheCurrentTaskOr')
        : undefined}
      accessibilityState={{ expanded: picker.open, disabled: picker.disabled }} disabled={picker.disabled}
      style={[styles.trigger, { maxWidth: props.maxWidth }, picker.disabled && styles.disabled]}
      onPress={() => { Keyboard.dismiss(); picker.show(); }}>
      <Feather name="git-branch" size={16} color={styles.label.color} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.label}>{current}</Text>
      <Feather name="chevron-down" size={14} color={styles.label.color} />
    </Pressable>}
    {picker.open && <BottomSheet visible fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
      title={title} titleAction={fetch} onClose={picker.close}>
      <IndicatorScrollView label={title} thumbColor={styles.label.color}>
        <SheetInset>
          {!!picker.error && <Text accessibilityRole="alert" style={styles.error}>{displayError(picker.error)}</Text>}
          {picker.fetch && picker.local.length > 0 && <Text style={styles.heading}>{t('client.gitSync.sourceBranch')}</Text>}
          {picker.local.map(option)}
          {picker.remote.length > 0 && <Text style={styles.heading}>{t('client.gitSync.targetBranch')}</Text>}
          {picker.remote.map(option)}
          {picker.status && !picker.local.length && !picker.remote.length && <Text style={styles.label}>
            {t('client.workspaceActions.noBranchesYet')}</Text>}
        </SheetInset>
      </IndicatorScrollView>
    </BottomSheet>}
  </>;
}

const useStyles = createThemedStyles(color => ({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 7,
    minHeight: 36, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10 },
  label: { flexShrink: 1, color: color('#6f8177', 'muted'), ...textMetrics(13, 20) },
  heading: { ...textMetrics(13, 20), color: color('#6f8177', 'muted'), fontWeight: '600',
    marginTop: 8, marginBottom: 4, marginHorizontal: 10 },
  fetch: { minWidth: 36, minHeight: 36, justifyContent: 'center', alignItems: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 10, borderRadius: 10 },
  selected: { backgroundColor: color('#e6f8f1', 'canvas') },
  details: { flex: 1, minWidth: 0 },
  name: { color: color('#13231c', 'ink'), ...textMetrics(14, 22), fontWeight: '600' },
  check: { color: color('#14806f', 'accent') },
  error: { color: color('#c84f47', 'danger'), ...textMetrics(13, 20), maxWidth: 400 },
  disabled: { opacity: .5 },
}));
