import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Keyboard, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { Modal } from '../components/Modal';
import { Ionicons } from '@expo/vector-icons';
import { LANGUAGE_OPTIONS, languageLabel, t, useLanguage, type Language } from '../i18n';
import { setLanguage } from '../i18n/preference';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { settingsColors } from './styles';

interface Anchor { x: number; y: number; width: number; height: number }
const MENU_MARGIN = 8;
const MENU_GAP = 6;
const MENU_MAX_HEIGHT = 240;
const MENU_MIN_WIDTH = 164;

function menuPosition(anchor: Anchor, viewport: { width: number; height: number }) {
  const below = viewport.height - anchor.y - anchor.height - MENU_GAP - MENU_MARGIN;
  const above = anchor.y - MENU_GAP - MENU_MARGIN;
  const openAbove = below < Math.min(MENU_MAX_HEIGHT, above);
  const width = Math.min(Math.max(MENU_MIN_WIDTH, anchor.width), viewport.width - MENU_MARGIN * 2);
  return {
    width, maxHeight: Math.max(0, Math.min(MENU_MAX_HEIGHT, openAbove ? above : below)),
    left: Math.max(MENU_MARGIN, Math.min(anchor.x, viewport.width - width - MENU_MARGIN)),
    ...(openAbove ? { bottom: viewport.height - anchor.y + MENU_GAP } : { top: anchor.y + anchor.height + MENU_GAP }),
  };
}

function LanguageOptions({ anchor, onClose, onChoose }: {
  anchor: RefObject<View | null>; onClose: () => void; onChoose: (language: Language) => void;
}) {
  const styles = useLocalStyles();
  const language = useLanguage();
  const [viewport, setViewport] = useState<{ width: number; height: number }>();
  const [position, setPosition] = useState<ReturnType<typeof menuPosition>>();
  useLayoutEffect(() => {
    if (!viewport?.width || !viewport.height) return;
    let cancelled = false;
    // Both roots extend behind the status bar. Window coordinates can exclude its height on Android.
    anchor.current?.measure((_, __, width, height, x, y) => {
      if (!cancelled && width > 0 && height > 0) {
        setPosition(menuPosition({ x, y, width, height }, viewport));
      }
    });
    return () => { cancelled = true; };
  }, [anchor, viewport]);
  return <Modal transparent animationType="none" onRequestClose={onClose}
    supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
    <View style={styles.overlay}
      onLayout={({ nativeEvent: { layout } }) => setViewport({ width: layout.width, height: layout.height })}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button"
        accessibilityLabel={t('client.mobile.close', { value1: t('client.settings.language') })} />
      {position && <View style={[styles.options, position]}
        accessibilityRole="radiogroup" accessibilityLabel={t('client.settings.language')}>
        <IndicatorScrollView label={t('client.settings.language')} thumbColor={styles.thumb.color}>
          {LANGUAGE_OPTIONS.map(option => <Pressable key={option.value} accessibilityRole="radio"
            accessibilityLabel={option.label} accessibilityState={{ checked: language === option.value }}
            style={[styles.option, language === option.value && styles.selected]}
            onPress={() => onChoose(option.value)}>
            <Text style={styles.text}>{option.label}</Text>
            {language === option.value && <Ionicons name="checkmark" size={18} style={styles.glyph} />}
          </Pressable>)}
        </IndicatorScrollView>
      </View>}
    </View>
  </Modal>;
}

export function LoginLanguagePicker() {
  const styles = useLocalStyles();
  const language = useLanguage();
  const viewport = useWindowDimensions();
  const landscape = viewport.width > viewport.height;
  const trigger = useRef<View>(null);
  const saving = useRef(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { setOpen(false); }, [landscape]);
  const choose = async (next: Language) => {
    if (saving.current) return;
    saving.current = true;
    setOpen(false);
    setError(!await setLanguage(next));
    saving.current = false;
  };
  return <View style={styles.container}>
    <Pressable ref={trigger} accessibilityRole="combobox" accessibilityLabel={t('client.settings.language')}
      accessibilityValue={{ text: languageLabel(language) }} accessibilityState={{ expanded: open }}
      style={styles.trigger} onPress={() => { Keyboard.dismiss(); setOpen(true); }}>
      <Ionicons name="globe-outline" size={18} style={styles.glyph} />
      <Text style={styles.language}>{languageLabel(language)}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} style={styles.glyph} />
    </Pressable>
    {open && <LanguageOptions anchor={trigger} onClose={() => setOpen(false)} onChoose={next => void choose(next)} />}
    {error && <Text accessibilityRole="alert" style={styles.error}>
      {t('client.mobile.languageChangedButCouldNotBeSavedChooseItAgain')}
    </Text>}
  </View>;
}

const useLocalStyles = createThemedStyles(color => ({
  container: { flexShrink: 1 },
  trigger: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
    gap: 7, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 1, borderRadius: 22,
    borderColor: color('#dce8df', 'border'), backgroundColor: color('#fff', 'surface') },
  language: { ...textMetrics(14, 20), color: color('#31483d', 'ink'), fontWeight: '500', flexShrink: 1 },
  text: { ...textMetrics(15, 23), color: color(settingsColors.ink, 'ink'), flexShrink: 1 },
  glyph: { color: color('#31483d', 'ink') },
  thumb: { color: color(settingsColors.muted, 'muted') },
  overlay: { flex: 1 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  options: { position: 'absolute', flexGrow: 0, maxWidth: 400, borderWidth: 1, borderRadius: 8, elevation: 8,
    borderColor: color(settingsColors.border, 'border'), backgroundColor: color('#fff', 'surface') },
  option: { minHeight: 48, padding: 12, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 8 },
  selected: { backgroundColor: color('#e5fbf3', 'accentSoft') },
  error: { ...textMetrics(14, 21), maxWidth: 400, color: color(settingsColors.danger, 'danger'), marginTop: 6 },
}));
