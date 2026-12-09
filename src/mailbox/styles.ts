import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { ThemeColor } from '../../vendor/shared/theme/mode';

// Match the shared Mail primary button's 72% ink / 28% accent contrast in the host palette.
function primaryBackground(color: ThemeColor) {
  const ink = color('#17251f', 'ink');
  const accent = color('#0b9b7c', 'accent');
  const channels = [1, 3, 5].map(start => {
    const a = parseInt(ink.slice(start, start + 2), 16);
    const b = parseInt(accent.slice(start, start + 2), 16);
    return Math.round(a * 0.72 + b * 0.28);
  });
  return 'rgb(' + channels.join(',') + ')';
}

export const useMailStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#ffffff', 'surface') },
  header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: color('#ffffff', 'surface'), borderBottomWidth: 1, borderColor: color('#dee6e1', 'border') },
  side: { minWidth: 52, alignItems: 'center' },
  title: { ...textMetrics(18, 28), fontWeight: '600', flex: 1, color: color('#19261f', 'ink') },
  toolbar: { paddingHorizontal: 16, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: color('#ffffff', 'surface'), borderBottomWidth: 1, borderColor: color('#dee6e1', 'border') },
  choice: { flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8,
    minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderRadius: 7, borderColor: color('#cfdcd4', 'border') },
  option: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { ...textMetrics(15, 22), flexShrink: 1, color: color('#34453b', 'ink') },
  name: { ...textMetrics(16, 24), fontWeight: '600', color: color('#1c2921', 'ink'), flexShrink: 1 },
  text: { ...textMetrics(16, 24), color: color('#26352c', 'ink'), flexShrink: 1 },
  muted: { ...textMetrics(14, 20), color: color('#627069', 'muted'), flexShrink: 1 },
  error: { ...textMetrics(14, 20), color: color('#a13631', 'danger'), paddingHorizontal: 16 },
  success: { ...textMetrics(14, 20), color: color('#137d56', 'accent'), paddingHorizontal: 16 },
  iconButton: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  button: { minHeight: 44, borderRadius: 7, paddingHorizontal: 16, paddingVertical: 6, alignSelf: 'flex-start',
    alignItems: 'center', justifyContent: 'center', backgroundColor: primaryBackground(color) },
  buttonText: { ...textMetrics(15, 22), fontWeight: '600', color: color('#ffffff', 'surface') },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.5 },
  empty: { paddingHorizontal: 24, paddingVertical: 64, gap: 10, alignItems: 'center' },
  emblem: { padding: 12, borderRadius: 18, backgroundColor: color('#e7f5ed', 'accentSoft') },
  centerText: { textAlign: 'center', maxWidth: 400 },
  form: { padding: 16, gap: 16 },
  field: { gap: 4 },
  input: { ...textMetrics(16, 24), paddingVertical: 8, paddingHorizontal: 12, minHeight: 46,
    color: color('#19261f', 'ink'), borderWidth: 1, borderRadius: 8,
    borderColor: color('#cfdcd4', 'border'), backgroundColor: color('#ffffff', 'surface') },
  messageInput: { minHeight: 156, textAlignVertical: 'top' },
  messageRow: { flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, paddingHorizontal: 16, backgroundColor: color('#ffffff', 'surface'),
    borderBottomWidth: 1, borderColor: color('#e2eae5', 'border') },
  summary: { flex: 1, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  unread: { backgroundColor: color('#147b56', 'accent') },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  reading: { gap: 12, padding: 18 },
  readerTitle: { ...textMetrics(21, 30), color: color('#17241c', 'ink'), fontWeight: '600' },
  accent: { color: color('#147b56', 'accent') },
  thumb: { color: color('#79867f', 'muted') },
}));
