import Feather from '@expo/vector-icons/Feather';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { t } from '../../i18n';
import { createThemedStyles } from '../../theme/styles';
import { textMetrics } from '../../theme/text';
import type { GitProjectModel } from '../../../vendor/shared/remote-chat/gitExtras/useGitProject';

export type Fields = { model: GitProjectModel };
type ButtonProps = {
  label: string; press: () => void; selected?: boolean; disabled?: boolean; expand?: boolean;
};

export function Action({ label, press, selected, disabled, expand }: ButtonProps) {
  const styles = useGitStyles();
  return <Pressable accessibilityLabel={label} accessibilityRole="button"
    accessibilityState={{ selected, disabled }} onPress={press} disabled={disabled}
    style={[styles.action, expand && styles.grow, selected && styles.selected, disabled && styles.disabled]}>
    <Text style={[styles.link, selected === false && styles.off]}>{label}</Text>
  </Pressable>;
}

export function Toggle({ label, press, selected }: ButtonProps) {
  const styles = useGitStyles();
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }}
    accessibilityLabel={label} style={styles.row} onPress={press}>
    <Feather name={selected ? 'check-square' : 'square'} size={18} color={styles.link.color} />
    <Text style={[styles.text, styles.grow]}>{label}</Text>
  </Pressable>;
}

export function Field({ label, suffix, secureTextEntry, ...props }: TextInputProps & {
  label: string; suffix?: ReactNode;
}) {
  const styles = useGitStyles();
  const [show, setShow] = useState(false);
  return <View style={styles.field}>
    <Text style={styles.text}>{label}</Text>
    <View style={styles.control}>
      <TextInput style={[styles.input, styles.grow]} autoCapitalize="none" autoCorrect={false}
        autoComplete="off" importantForAutofill="no" spellCheck={false} accessibilityLabel={label}
        placeholderTextColor={styles.muted.color} secureTextEntry={secureTextEntry && !show} {...props} />
      {secureTextEntry && <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ expanded: show }} style={styles.icon} onPress={() => setShow(value => !value)}>
        <Feather name={show ? 'eye-off' : 'eye'} size={18} color={styles.muted.color} />
      </Pressable>}
      {suffix}
    </View>
  </View>;
}

export function Destination({ model }: Fields) {
  const styles = useGitStyles();
  const { form, change } = model;
  return <>
    <Field label={t('client.gitProject.directory')} maxLength={4096} value={model.path}
      onChangeText={model.directory} suffix={<Pressable accessibilityRole="button" style={styles.icon}
        accessibilityLabel={t('client.gitProject.browse')} onPress={() => model.browse(true)}>
        <Feather name="folder" size={18} color={styles.muted.color} /></Pressable>} />
    {!model.clone ? <>
      <Text style={styles.muted}>{t('client.gitProject.directoryHint')}</Text>
      <Field label={t('client.gitSync.initialBranch')} maxLength={200}
        value={form.branch} onChangeText={branch => change({ branch })} />
    </> : <>
      <View style={styles.row}>
        <Toggle label={t('client.gitSync.shallow')} selected={form.shallow}
          press={() => change({ shallow: !form.shallow })} />
        <Toggle label={t('client.gitSync.recursive')} selected={form.recursive}
          press={() => change({ recursive: !form.recursive })} />
      </View>
      {form.shallow && <Field label={t('client.gitSync.depth')} inputMode="numeric" maxLength={7}
        value={form.depth} onChangeText={depth => change({ depth })} />}
    </>}
  </>;
}

export function Remember({ model: { form, change } }: Fields) {
  return <Toggle label={t('client.gitProject.remember')} selected={form.remember}
    press={() => change({ remember: !form.remember })} />;
}

export const useGitStyles = createThemedStyles(color => ({
  form: { gap: 12, paddingHorizontal: 18, paddingBottom: 12, alignSelf: 'center', width: '100%', maxWidth: 540 },
  column: { gap: 12, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, flexWrap: 'wrap', minHeight: 32 },
  tabs: { flexDirection: 'row', gap: 4, borderRadius: 10, padding: 3, backgroundColor: color('#f4f7f5', 'canvas') },
  grow: { flex: 1, minWidth: 0 },
  between: { justifyContent: 'space-between' },
  panel: { gap: 10, borderRadius: 10, padding: 12, backgroundColor: color('#f4f7f5', 'canvas'),
    borderWidth: 1, borderColor: color('#dce6e0', 'border') },
  field: { gap: 5 },
  control: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8,
    borderColor: color('#dce6e0', 'border'), backgroundColor: color('#fff', 'surface') },
  input: { ...textMetrics(14, 22), minHeight: 42, paddingVertical: 8, paddingHorizontal: 10,
    color: color('#13231c', 'ink') },
  text: { ...textMetrics(14, 22), flexShrink: 1, color: color('#13231c', 'ink') },
  muted: { ...textMetrics(13, 20), flexShrink: 1, color: color('#6f8177', 'muted') },
  error: { ...textMetrics(14, 22), flexShrink: 1, color: color('#c44545', 'danger') },
  link: { ...textMetrics(14, 22), color: color('#14806f', 'accent'), textAlign: 'center', flexShrink: 1 },
  off: { color: color('#13231c', 'ink') },
  code: { ...textMetrics(18, 26), fontWeight: '700', textAlign: 'center', color: color('#13231c', 'ink') },
  icon: { padding: 10, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: 38, flexShrink: 1, paddingHorizontal: 6, justifyContent: 'center', borderRadius: 8 },
  selected: { backgroundColor: color('#e6f8f1', 'accentSoft') },
  disabled: { opacity: .45 },
  list: { maxHeight: 216, borderRadius: 8, borderWidth: 1, borderColor: color('#dce6e0', 'border') },
  item: { paddingHorizontal: 12, paddingVertical: 6, minHeight: 42 },
}));
