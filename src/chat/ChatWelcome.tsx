import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Text, View, type ViewProps } from 'react-native';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { palette, useStyles } from './styles';

const ICON_SIZE = 28;
const GAP = 12;
const COMPACT_GAP = 6;

export function welcomeLayout(height: number, titleHeight: number, hintHeight: number) {
  const textHeight = titleHeight + hintHeight;
  const icon = height >= textHeight + ICON_SIZE + 2 * GAP + COMPACT_GAP;
  return {
    icon,
    title: height >= titleHeight,
    hint: height >= textHeight + 2 * COMPACT_GAP,
    gap: icon ? GAP : COMPACT_GAP,
  };
}

type Props = Pick<ViewProps, 'onLayout'> & { height?: number };

export function ChatWelcome({ height = Infinity, onLayout }: Props) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const [titleHeight, setTitleHeight] = useState(0);
  const [hintHeight, setHintHeight] = useState(0);
  const visible = welcomeLayout(height, titleHeight, hintHeight);
  // Keep measuring wrapped translations and system fonts even while a line is out of the flow.
  return <View onLayout={onLayout} style={[styles.welcome, { gap: visible.gap }]}>
    {visible.icon && <Ionicons name="terminal-outline" size={ICON_SIZE} color={color(palette.green, 'accent')} />}
    <Text aria-hidden={!visible.title} style={[styles.welcomeTitle, !visible.title && styles.welcomeMeasure]}
      onLayout={event => setTitleHeight(event.nativeEvent.layout.height)}>
      {t('client.chat.whatShallWeWorkOn')}
    </Text>
    <Text aria-hidden={!visible.hint} style={[styles.welcomeHint, !visible.hint && styles.welcomeMeasure]}
      onLayout={event => setHintHeight(event.nativeEvent.layout.height)}>
      {t('client.chat.askAQuestionOrChooseAProjectToGetStarted')}
    </Text>
  </View>;
}
