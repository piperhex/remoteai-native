import { displayText } from '../i18n/index';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { useState } from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { textMetrics } from '../theme/text';
import type { ComposerMode } from '../../vendor/shared/remote-chat/client/useComposerMode';
import { GOAL_STATUS, type ThreadGoal } from '../../vendor/shared/conversation/goalTypes';
import { BottomSheet } from '../components/BottomSheet';
import { SheetScrollView } from '../components/SheetScrollView';
import { palette } from './styles';

interface Props {
  goal?: ThreadGoal | null;
  mode?: ComposerMode;
  exit: () => void;
  disabled: boolean;
  remove: () => void;
}

export function ComposerGoal({ goal, mode, exit, disabled, remove }: Props) {
  const styles = useStyles();
  const color = useThemeColor();
  const [open, setOpen] = useState(false);
  useLanguage();
  if (!mode && !goal) return null;
  const plan = mode === 'plan';
  const saved = !mode && !!goal;
  const ink = color(palette.green, 'accent');
  const label = t(saved ? 'client.chat.viewGoal' : plan ? 'client.composer.exitPlan' : 'client.composer.exitGoal');
  return <>
    <View style={styles.control}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!saved && disabled}
        accessibilityState={{ disabled: !saved && disabled, expanded: saved ? open : undefined }}
        style={styles.preview} onPress={() => {
          if (!saved) { exit(); return; }
          Keyboard.dismiss(); setOpen(true);
        }}>
        {plan ? <Ionicons name="bulb-outline" size={16} color={ink} />
          : <Feather name="target" size={16} color={ink} />}
        <Text style={styles.label}>{t(plan ? 'client.composer.plan' : 'client.chat.goal')}</Text>
      </Pressable>
      {saved && <Pressable accessibilityRole="button" accessibilityLabel={t('client.mobile.removeGoal')}
        disabled={disabled} accessibilityState={{ disabled }} onPress={remove}
        style={[styles.remove, disabled && { opacity: 0.4 }]}>
        <Feather name="x" size={16} color={ink} />
      </Pressable>}
    </View>
    {open && saved && goal && <BottomSheet visible title={t('client.chat.goalDetails')} maxWidth={400}
      onClose={() => setOpen(false)}>
      <SheetScrollView contentContainerStyle={styles.details}>
        <Text style={styles.label}>{displayText(GOAL_STATUS[goal.status])}</Text>
        <Text selectable style={styles.objective}>{goal.objective}</Text>
      </SheetScrollView>
    </BottomSheet>}
  </>;
}

const useStyles = createThemedStyles((color) => ({
  control: { flexDirection: 'row', alignItems: 'center' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 4 },
  label: { color: color(palette.green, 'accent'), ...textMetrics(13, 20) },
  remove: { minWidth: 36, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  details: { gap: 12, paddingHorizontal: 0, paddingBottom: 20 },
  objective: { color: color(palette.ink, 'ink'), ...textMetrics(15, 24) },
}));
