import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export const useNotesStyles = createThemedStyles(color => {
  const ink = color('#181818', 'ink');
  const paper = color('#fff', 'surface');
  const muted = color('#718078', 'muted');
  const accent = color('#078762', 'accent');
  const wash = color('#e7f5ee', 'accentSoft');
  const line = color('#e2e8e6', 'border');
  return {
    page: { flex: 1, backgroundColor: paper },
    hidden: { display: 'none' },
    drop: { position: 'absolute', left: 8, right: 8, top: 8, bottom: 8, borderRadius: 12, borderWidth: 2,
      borderStyle: 'dashed', borderColor: accent, backgroundColor: wash, alignItems: 'center', justifyContent: 'center',
      flexDirection: 'row', gap: 8, padding: 16 },
    dropText: { ...textMetrics(16, 24), color: accent, fontWeight: '600', flexShrink: 1, maxWidth: 400 },
    menu: { position: 'absolute', borderRadius: 12, padding: 5, backgroundColor: paper, borderColor: line,
      borderWidth: 1, elevation: 8, shadowColor: '#000', shadowOpacity: .16, shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 }, maxWidth: '94%' },
    menuItem: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 8,
      paddingHorizontal: 12, paddingVertical: 8 },
    menuText: { ...textMetrics(14, 21), flexShrink: 1, color: ink, maxWidth: 400 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 6, paddingRight: 12,
      paddingVertical: 6, minHeight: 56 },
    action: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    add: { backgroundColor: wash },
    pressed: { opacity: .56 },
    heading: { ...textMetrics(18, 28), flex: 1, color: ink, fontWeight: '600' },
    status: { ...textMetrics(13, 20), color: muted, flexShrink: 1 },
    flexible: { flex: 1 },
    search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16,
      marginTop: 4, marginBottom: 12, gap: 8, borderRadius: 9, paddingHorizontal: 12,
      backgroundColor: color('#f3f6f5', 'elevated') },
    input: { ...textMetrics(16, 24), color: ink, flex: 1, paddingHorizontal: 0, paddingVertical: 10 },
    name: { ...textMetrics(22, 33), color: ink, fontWeight: '600', paddingHorizontal: 16,
      marginTop: 4, marginBottom: 14 },
    row: { flexDirection: 'row', paddingVertical: 14, paddingHorizontal: 18, gap: 12 },
    rowIcon: { paddingTop: 4 },
    rowTitle: { ...textMetrics(17, 26), color: ink, fontWeight: '600' },
    details: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 8 },
    footer: { flexDirection: 'row', alignItems: 'flex-start', padding: 14, borderTopColor: line,
      borderTopWidth: 1, gap: 7 },
    welcome: { alignItems: 'center', marginTop: 72, gap: 12, padding: 28 },
    emblem: { width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
      backgroundColor: wash, marginBottom: 6 },
    emptyTitle: { ...textMetrics(18, 28), color: ink, fontWeight: '600', textAlign: 'center' },
    caption: { ...textMetrics(14, 23), color: muted, maxWidth: 330, textAlign: 'center', marginBottom: 8 },
    primary: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 8, backgroundColor: accent,
      minHeight: 44, paddingHorizontal: 16, paddingVertical: 6 },
    primaryText: { ...textMetrics(16, 24), color: color('#fff', 'canvas'), fontWeight: '600', flexShrink: 1 },
    banner: { backgroundColor: wash, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14,
      paddingVertical: 6, gap: 8, flexWrap: 'wrap' },
    message: { ...textMetrics(14, 21), color: ink, flexGrow: 1, flexShrink: 1, flexBasis: 130, maxWidth: 400 },
    downloadMessage: { flexGrow: 0, flexBasis: 'auto' },
    viewDownload: { marginEnd: 'auto' },
    link: { ...textMetrics(14, 21), color: accent, fontWeight: '600' },
  };
});
