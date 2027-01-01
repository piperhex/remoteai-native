import { createThemedStyles } from '../../theme/styles';
import { textMetrics } from '../../theme/text';
import { palette } from '../styles';

export const useSideStyles = createThemedStyles(color => {
  const ink = color(palette.ink, 'ink');
  const muted = color(palette.muted, 'muted');
  const green = color(palette.green, 'accent');
  const border = color(palette.border, 'border');
  const soft = color(palette.pale, 'accentSoft');
  return {
    fill: { flex: 1 },
    muted: { color: muted },
    accent: { color: green },
    row: { flexDirection: 'row', alignItems: 'center' },
    disabled: { opacity: .45 },
    icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    fullAccess: { backgroundColor: color('#fff7e6', 'warningSoft'), borderRadius: 20 },
    warning: { color: color('#946617', 'warning') },
    approvals: { paddingHorizontal: 16, gap: 10 },
    intro: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 6 },
    heading: { ...textMetrics(16, 22), fontWeight: '600', color: ink, textAlign: 'center' },
    hint: { ...textMetrics(14, 22), color: muted, textAlign: 'center', maxWidth: 336 },
    body: { ...textMetrics(14, 22), color: ink },
    status: { ...textMetrics(13, 20), color: muted, textAlign: 'center', paddingHorizontal: 20, marginVertical: 8 },
    entry: { flexDirection: 'row', gap: 10, minHeight: 48, paddingHorizontal: 20, paddingVertical: 9,
      alignItems: 'center' },
    label: { ...textMetrics(14, 20), color: ink, flex: 1 },
    selected: { backgroundColor: soft },
    meta: { ...textMetrics(13, 20), color: muted, flexShrink: 1 },
    search: { ...textMetrics(14, 20), paddingHorizontal: 12, paddingVertical: 8, color: ink,
      marginHorizontal: 16, marginVertical: 8, borderColor: border, borderWidth: 1, borderRadius: 9 },
    images: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
    exchange: { paddingHorizontal: 20, paddingVertical: 9, gap: 10 },
    bubble: { alignSelf: 'flex-end', maxWidth: '90%', backgroundColor: soft, borderRadius: 15,
      paddingVertical: 6, paddingHorizontal: 14 },
    activity: { flexDirection: 'row', gap: 9, alignItems: 'center', minHeight: 36, paddingVertical: 3 },
    count: { ...textMetrics(12, 18), color: muted, paddingHorizontal: 6, borderRadius: 12,
      backgroundColor: color(palette.background, 'canvas'), fontVariant: ['tabular-nums'] },
    steps: { gap: 5, marginVertical: 4, paddingStart: 12, borderStartWidth: 1, borderStartColor: border },
    detail: { marginTop: 4, marginBottom: 10 },
    issue: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    error: { ...textMetrics(13, 20), color: color(palette.danger, 'danger'), flexShrink: 1,
      paddingHorizontal: 16, textAlign: 'center' },
    composer: { marginTop: 8, marginBottom: 12, marginHorizontal: 12, padding: 8, gap: 3,
      borderRadius: 16, borderColor: border, borderWidth: 1 },
    landscape: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 6,
      paddingVertical: 6 },
    inputGroup: { gap: 3 },
    textarea: { ...textMetrics(15, 22), paddingHorizontal: 5, paddingVertical: 4, maxHeight: 118,
      color: ink, textAlignVertical: 'top' },
    send: { width: 38, height: 38, borderRadius: 19, backgroundColor: green, alignItems: 'center',
      justifyContent: 'center' },
    inactive: { backgroundColor: border },
    strip: { flexGrow: 0, maxHeight: 66 },
    compactStrip: { maxWidth: 130 },
    previews: { padding: 5, gap: 8 },
    thumbnail: { width: 56, height: 56, borderRadius: 10 },
    remove: { position: 'absolute', top: -4, right: -4, borderRadius: 12, backgroundColor: '#17211bd9',
      width: 24, height: 24, justifyContent: 'center', alignItems: 'center',
      borderColor: color('#fff', 'surface'), borderWidth: 1 },
  };
});
