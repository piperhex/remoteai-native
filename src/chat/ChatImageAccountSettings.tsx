import Feather from '@expo/vector-icons/Feather';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import {
  imageNotice, rowDetails, useImageAccounts, type ImageAccountState, type ImageChoice,
  type ImageSelection, type ImageSettingsApi,
} from '../../vendor/shared/remote-chat/imageAccounts';
import { chooseModel, sameSelection } from '../../vendor/shared/remote-chat/imageChoices';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { displayText, t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { palette } from './styles';

function Option({ state, value, title, subtitle }: {
  state: ImageAccountState; value: ImageSelection; title: string; subtitle?: string;
}) {
  const styles = useAccountStyles();
  const active = sameSelection(state.selection, value);
  const color = active ? styles.accent.color : styles.hint.color;
  return <Pressable accessibilityRole="radio" accessibilityLabel={title}
    accessibilityState={{ checked: active, disabled: !!state.busy }} disabled={!!state.busy}
    style={[styles.option, !subtitle && styles.modelOption, active && styles.active]}
    onPress={() => void state.choose(value)}>
    {!!subtitle && <Feather name={value.kind === 'chat' ? 'users' : 'user'} size={18} color={color} />}
    <View style={styles.identity}>
      <Text style={[styles.title, !subtitle && !active && styles.normal, active && styles.accent]}>{title}</Text>
      {!!subtitle && <Text style={styles.hint}>{subtitle}</Text>}
    </View>
    <View style={[styles.radio, active && styles.selected]}>
      {active && <View style={styles.dot} />}
    </View>
  </Pressable>;
}

function Account({ state, row }: { state: ImageAccountState; row: ImageChoice }) {
  const styles = useAccountStyles();
  if (!state.input && !row.provider) {
    return <Option state={state} title={row.title} subtitle={row.plan} value={chooseModel(row)} />;
  }
  const { active, expanded, models, selected, loading, failed, empty } = rowDetails(state, row);
  const action = active ? t('client.imageGeneration.auto') : t('client.imageGeneration.chooseModel');
  const color = active ? styles.accent.color : styles.hint.color;
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={row.title}
      accessibilityValue={{ text: selected ?? action }}
      accessibilityState={{ expanded, selected: active, disabled: !!state.busy }} disabled={!!state.busy}
      style={[styles.option, active && styles.active]} onPress={() => state.toggle(row)}>
      <Feather name={row.provider ? 'box' : 'user'} size={18} color={color} />
      <View style={styles.identity}>
        <Text style={[styles.title, active && styles.accent]}>{row.title}</Text>
        <Text style={styles.hint}>{row.provider ? t('client.imageGeneration.thirdParty') : row.plan}</Text>
      </View>
      <Text style={[styles.model, styles.accent]}>{selected ?? action}</Text>
      <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={color} />
    </Pressable>
    {expanded && <View style={styles.models}>
      {!row.provider && <Option state={state} title={t('client.imageGeneration.auto')} value={chooseModel(row)} />}
      {models.map(model => <Option state={state} key={model} title={model} value={chooseModel(row, model)} />)}
      {loading && <Text style={[styles.hint, styles.modelOption]}>{t('client.composer.loadingSettings')}</Text>}
      {empty && <Text style={[styles.hint, styles.modelOption]}>{t('client.imageGeneration.noInputs')}</Text>}
      {failed && <View style={[styles.message, styles.modelOption]}>
        <Text accessibilityRole="alert" style={styles.error}>{t('client.imageGeneration.modelsError')}</Text>
        <Pressable accessibilityRole="button" disabled={!!state.busy} hitSlop={6}
          onPress={() => void state.read(row.id)}>
          <Text style={[styles.title, styles.accent]}>{t('client.terminal.retry')}</Text>
        </Pressable>
      </View>}
    </View>}
  </View>;
}

function AccountList({ state }: { state: ImageAccountState }) {
  const styles = useAccountStyles();
  const { count } = state;
  return <View style={styles.card} accessibilityRole="radiogroup">
    <Option state={state} value={{ kind: 'chat' }} title={t('client.imageGeneration.follow')}
      subtitle={t('client.imageGeneration.followHint')} />
    <View style={styles.heading}>
      <Text style={styles.title}>{t('client.imageGeneration.fixed')} <Text style={styles.count}>{count}</Text></Text>
      {count > 0 && <View style={styles.search}>
        <Feather name="search" size={15} color={styles.hint.color} />
        <TextInput autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing"
          placeholder={t('client.imageGeneration.search')} accessibilityLabel={t('client.imageGeneration.search')}
          value={state.query} onChangeText={state.search} placeholderTextColor={styles.hint.color}
          style={styles.input} />
      </View>}
    </View>
    {state.choices.map(row => <Account row={row} state={state} key={row.key} />)}
    {!state.choices.length && <Text style={styles.empty}>
      {t(count ? 'client.imageGeneration.noMatch' : 'client.imageGeneration.empty')}
    </Text>}
  </View>;
}

function Routes({ state }: { state: ImageAccountState }) {
  const styles = useAccountStyles();
  return <View style={styles.routes}>
    {(['output', 'input'] as const).map(route => {
      const active = state.route === route;
      const disabled = !!state.busy || (route === 'input' && state.snapshot?.inputSelection === undefined);
      return <Pressable key={route} accessibilityRole="button" accessibilityState={{ selected: active, disabled }}
        disabled={disabled} style={[styles.route, active && styles.routeActive]}
        onPress={() => state.switchRoute(route)}>
        <Text style={[styles.routeText, active && styles.accent]}>
          {t(route === 'input' ? 'client.imageGeneration.input' : 'client.imageGeneration.output')}
        </Text>
      </Pressable>;
    })}
  </View>;
}

export function ChatImageAccountSettings({ api, close, textOnly }: {
  api: ImageSettingsApi; close: () => void; textOnly: boolean;
}) {
  useLanguage();
  const state = useImageAccounts(api);
  const { snapshot, busy, error } = state;
  const notice = imageNotice(state, textOnly);
  const styles = useAccountStyles();
  return <BottomSheet visible fullWidthContent title={t('client.imageGeneration.title')}
    maxWidth={SHEET_READABLE_WIDTH} onBack={close} onClose={close}>
    <IndicatorScrollView label={t('client.imageGeneration.account')} thumbColor={styles.hint.color}>
      <View style={styles.panel}>
        <View style={styles.top}>
          <Routes state={state} />
          <Pressable accessibilityRole="button" disabled={!!busy} style={styles.refresh} hitSlop={6}
            accessibilityLabel={t('client.imageGeneration.refresh')} onPress={() => void state.load()}>
            {busy ? <ActivityIndicator size="small" color={styles.hint.color} /> :
              <Feather name="refresh-cw" size={16} color={styles.hint.color} />}
          </Pressable>
        </View>
        <Text style={styles.hintText}>
          {t(state.input ? 'client.imageGeneration.inputHint' : 'client.imageGeneration.hint')}
        </Text>
        {notice && <View style={styles.message}>
          <Feather name="alert-circle" size={16} color={styles.hint.color} />
          <Text style={styles.description}>{t(notice)}</Text>
        </View>}
        {!!error && <View style={styles.message}>
          <Text accessibilityRole="alert" style={styles.error}>{displayText(error)}</Text>
          {!snapshot && <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => void state.load()}>
            <Text style={[styles.title, styles.accent]}>{t('client.terminal.retry')}</Text>
          </Pressable>}
        </View>}
        {!snapshot && !!busy && <Text style={styles.hint}>{t('client.composer.loadingSettings')}</Text>}
        {snapshot && <AccountList state={state} />}
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}

const useAccountStyles = createThemedStyles(color => {
  const muted = color(palette.muted, 'muted');
  const ink = color(palette.ink, 'ink');
  const borderColor = color(palette.border, 'border');
  const accent = color(palette.green, 'accent');
  return {
    panel: { gap: 12, paddingHorizontal: 20, paddingBottom: 16 },
    top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    routes: { flex: 1, flexDirection: 'row', gap: 3, padding: 3, borderRadius: 10,
      backgroundColor: color(palette.border, 'border') },
    route: { flex: 1, paddingVertical: 6, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center',
      borderRadius: 8 },
    routeActive: { backgroundColor: color('#fff', 'surface') },
    routeText: { ...textMetrics(14, 21), color: muted, fontWeight: '600', textAlign: 'center' },
    hintText: { ...textMetrics(14, 22), color: muted },
    description: { ...textMetrics(14, 22), color: muted, flex: 1 },
    refresh: { alignItems: 'center', justifyContent: 'center', width: 32, height: 32,
      borderWidth: 1, borderColor, borderRadius: 9 },
    message: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 400 },
    error: { flex: 1, color: color(palette.danger, 'danger'), ...textMetrics(14, 22) },
    card: { borderWidth: 1, borderColor, borderRadius: 14, overflow: 'hidden' },
    heading: { padding: 12, gap: 10, borderTopWidth: 1, borderColor },
    title: { ...textMetrics(14, 21), color: ink, fontWeight: '600', flexShrink: 1 },
    count: { ...textMetrics(14, 21), color: muted, fontWeight: '400' },
    hint: { ...textMetrics(13, 20), color: muted },
    search: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, minHeight: 38, gap: 7,
      borderWidth: 1, borderRadius: 8, borderColor },
    input: { ...textMetrics(14, 21), flex: 1, color: ink, paddingHorizontal: 0 },
    option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderTopWidth: 1, borderColor },
    identity: { flex: 1 },
    normal: { fontWeight: '400' },
    models: { backgroundColor: color(palette.background, 'canvas') },
    model: { ...textMetrics(14, 21), textAlign: 'right', maxWidth: '44%', flexShrink: 1 },
    modelOption: { paddingVertical: 10, paddingLeft: 40, paddingRight: 12 },
    active: { backgroundColor: color(palette.pale, 'accentSoft') },
    accent: { color: accent },
    radio: { alignItems: 'center', justifyContent: 'center', width: 18, height: 18,
      borderWidth: 1, borderColor: muted, borderRadius: 9 },
    selected: { borderColor: accent },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: accent },
    empty: { ...textMetrics(14, 22), marginVertical: 20, marginHorizontal: 16, textAlign: 'center', color: muted },
  };
});
