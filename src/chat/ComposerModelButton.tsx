import { displayText } from '../i18n/index';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import Feather from '@expo/vector-icons/Feather';
import { Pressable, Text, View } from 'react-native';
import { mobileComposerLabels, type ComposerSettings } from '../../vendor/shared/remote-chat/composer';
import { requestSpeedSuffix, speedBoltCount } from '../../vendor/shared/remote-chat/requestSpeed';
import { t } from '../i18n';
import { useStyles } from './styles';
import type { Model } from './types';

export function ComposerModelButton({ models, selection, compact, disabled = false, onPress }: {
  models: Model[]; selection: ComposerSettings; compact: boolean; disabled?: boolean; onPress: () => void;
}) {
  const styles = useStyles();
  const indicatorStyles = useIndicatorStyles();
  const { label, accessibleLabel, symbol } = mobileComposerLabels(models, selection, displayText);
  const bolts = speedBoltCount(selection.speed ?? 'normal');
  const { color, fontSize } = styles.composerModelText;
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
    style={[styles.composerModel, compact && styles.composerModelCompact, disabled && styles.disabled]}
    accessibilityLabel={t("client.mobile.chatSettings", {
      value1: accessibleLabel + requestSpeedSuffix(selection.speed, displayText),
    })}
    onPress={onPress}>
    {compact && !symbol && <Feather name="sliders" size={19} color={color} />}
    {compact && !!symbol && <Text style={[indicatorStyles.symbol, { color }]}>{symbol}</Text>}
    {!compact && <>
      <Text numberOfLines={1} ellipsizeMode="head" style={styles.composerModelText}>{label}</Text>
      {bolts > 0 && <View style={indicatorStyles.row} accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <Text style={[styles.composerModelText, indicatorStyles.separator]}>·</Text>
        {Array.from({ length: bolts }, (_, index) =>
          <Feather key={index} name="zap" size={fontSize} color={color} allowFontScaling />)}
      </View>}
      <Feather name="chevron-down" size={12} color={color} />
    </>}
  </Pressable>;
}

const useIndicatorStyles = createThemedStyles(() => ({
  symbol: { ...textMetrics(20, 24), textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  separator: { marginRight: 4, flexShrink: 0 },
}));
