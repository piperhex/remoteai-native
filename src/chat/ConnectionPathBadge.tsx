import { Text, View } from 'react-native';
import type { AttemptPath } from '../../vendor/shared/remote-chat/connectionAttempts';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export function ConnectionPathBadge({ path, label }: { path: AttemptPath; label: string }) {
  const css = useStyles();
  return <View style={[css.badge, path === 'direct' && css.direct]}>
    <Text style={[css.label, path === 'direct' && css.directLabel]}>{label}</Text>
  </View>;
}

const useStyles = createThemedStyles(color => ({
  badge: { paddingHorizontal: 8, borderRadius: 6, backgroundColor: color('#f4f6f5', 'canvas') },
  direct: { backgroundColor: color('#edf7f0', 'accentSoft') },
  label: { ...textMetrics(12, 18), fontWeight: '600', color: color('#245e91', 'info') },
  directLabel: { color: color('#11694a', 'accent') },
}));
