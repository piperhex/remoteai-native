import { useLibraryStyles } from './libraryStyles';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

const useExtraStyles = createThemedStyles(color => {
  const ink = color('#181818', 'ink');
  const paper = color('#fff', 'surface');
  const accent = color('#078762', 'accent');
  const wash = color('#e7f5ee', 'accentSoft');
  const line = color('#e2e8e6', 'border');
  return {
    treeTools: { flexDirection: 'row', alignItems: 'center', marginStart: 8, marginEnd: 12, gap: 2, marginBottom: 4 },
    root: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, gap: 7, minHeight: 40,
      borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
    rootLabel: { ...textMetrics(14, 21), color: color('#718078', 'muted'), flexShrink: 1, fontWeight: '500' },
    outline: { borderStyle: 'dashed', borderColor: accent },
    dropTarget: { borderStyle: 'solid', borderColor: accent, backgroundColor: wash },
    highlight: { position: 'absolute', inset: 0, borderRadius: 8, borderWidth: 2, borderColor: accent },
    node: { flexDirection: 'row', alignItems: 'center', borderRadius: 8 },
    itemTitle: { ...textMetrics(15, 23), color: ink, fontWeight: '600' },
    thumbnail: { width: 36, height: 32, borderRadius: 6, backgroundColor: wash, overflow: 'hidden',
      alignItems: 'center', justifyContent: 'center' },
    more: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', marginEnd: 8 },
    folderRow: { paddingVertical: 9, alignItems: 'center', gap: 8 },
    // Keep the handle clear of the system back gesture at the screen edge.
    grip: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', marginEnd: 20, opacity: .7 },
    dragBubble: { position: 'absolute', top: 0, alignSelf: 'center', maxWidth: '90%', flexDirection: 'row',
      alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 12, borderWidth: 1, borderColor: accent,
      borderRadius: 9, backgroundColor: paper, elevation: 5 },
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
    danger: { color: color('#d44e47', 'danger') },
    dialog: { width: '90%', maxWidth: 380, maxHeight: '95%', backgroundColor: paper, borderRadius: 14,
      paddingVertical: 20, gap: 14 },
    dialogInput: { flex: 0, borderBottomWidth: 1, borderColor: accent },
    dialogTarget: { ...textMetrics(14, 21), fontWeight: '600', color: ink, marginBottom: 7 },
    name: { ...textMetrics(22, 33), color: ink, fontWeight: '600', paddingHorizontal: 16,
      marginTop: 4, marginBottom: 14 },
    downloadMessage: { flexGrow: 0, flexBasis: 'auto' },
    viewDownload: { marginEnd: 'auto' },
  };
});

export function useTreeStyles() {
  return { ...useLibraryStyles(), ...useExtraStyles() };
}
