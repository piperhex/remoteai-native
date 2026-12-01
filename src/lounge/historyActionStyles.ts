import { createLoungeStyles } from './theme';
import { textMetrics } from '../theme/text';

export const useHistoryActionStyles = createLoungeStyles(color => ({
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end',
    gap: 8, paddingHorizontal: 16, paddingVertical: 4 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8, flexShrink: 1 },
  buttonText: { ...textMetrics(14, 22), color: color('#456c96', 'info'), flexShrink: 1 },
  danger: { color: color('#dc5454', 'danger') },
  count: { ...textMetrics(14, 22), color: color('#202b33', 'ink'), flexGrow: 1, flexShrink: 1 },
  disabled: { opacity: 0.45 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minWidth: 0 },
  checkbox: { marginTop: 8 },
  content: { flex: 1, minWidth: 0 },
  selected: { backgroundColor: color('#deebf7', 'infoSoft'), borderRadius: 10 },
}));
