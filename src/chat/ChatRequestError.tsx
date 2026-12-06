import { Pressable, Text, View } from 'react-native';
import { isModelCapacityError } from '../../vendor/shared/conversation/requestError';
import { errorTime, requestErrorActions, requestErrorLabel, type TurnRequestError } from '../../vendor/shared/conversation/turnRequestErrors';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { ChatCapacityErrorNotice } from './ChatCapacityErrorNotice';
import { ChatRetryButton } from './ChatRetryButton';
import type { Turn } from './types';

/** Keep each failure at its message boundary, independently of the turn summary. */
export function ChatRequestError({ turn, record, onOpen, historical = false }: {
  turn: Turn; record: TurnRequestError; onOpen: () => void; historical?: boolean;
}) {
  const styles = useStyles();
  useLanguage();
  const { retry, stream } = historical ? {} : requestErrorActions(turn, record);
  const time = errorTime(record);
  if (isModelCapacityError(record.error)) return <ChatCapacityErrorNotice turnId={turn.id}
    time={time} retry={retry || !!stream} retryAtMs={stream?.retryAtMs} />;
  return <View style={styles.error}>
    <Text accessibilityRole="alert" style={styles.notice}>
      {t(requestErrorLabel(turn, record))}
    </Text>
    {time && <Text style={styles.notice}>{time}</Text>}
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.chat.viewErrorDetails')}
        onPress={onOpen}>
        <Text style={[styles.notice, styles.link]}>{t('client.chat.viewErrorDetails')}</Text>
      </Pressable>
      {(retry || stream) && <ChatRetryButton turnId={turn.id} retryAtMs={stream?.retryAtMs} />}
    </View>
  </View>;
}

const useStyles = createThemedStyles(color => ({
  error: { maxWidth: 400, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  notice: { maxWidth: '100%', flexShrink: 1, ...textMetrics(12, 20), color: color('#c96c3d', 'warning') },
  link: { textDecorationLine: 'underline' },
}));
