import { settingsColors } from '../settings/styles';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export const useDeviceStyles = createThemedStyles(color => ({
  inset: { gap: 12, paddingBottom: 12 },
  group: { gap: 6 },
  choices: { backgroundColor: color(settingsColors.canvas, 'canvas'), borderRadius: 14, paddingHorizontal: 14 },
  choice: { gap: 10, minHeight: 48 },
  nextChoice: { borderTopWidth: 1, borderTopColor: color('#e5e9eb', 'border') },
  choiceLabel: { ...textMetrics(15, 23), color: color(settingsColors.ink, 'ink') },
  choiceText: { flex: 1, minWidth: 0 },
  caution: { ...textMetrics(15, 23), fontWeight: '700', color: color('#b73c27', 'danger') },
  code: { ...textMetrics(14, 22), color: color(settingsColors.ink, 'ink'), fontFamily: 'monospace',
    textAlign: 'left', backgroundColor: color(settingsColors.canvas, 'canvas'), padding: 12, borderRadius: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14,
    backgroundColor: color('#e6f8f0', 'accentSoft') },
  statusLabel: { ...textMetrics(15, 23), flex: 1, color: color('#08745d', 'accent'), fontWeight: '700' },
  secondary: { minHeight: 46, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, alignItems: 'center',
    justifyContent: 'center', backgroundColor: color('#eef3f0', 'canvas') },
  secondaryText: { ...textMetrics(15, 22), flexShrink: 1, color: color('#11715d', 'accent'),
    fontWeight: '600', textAlign: 'center' },
}));
