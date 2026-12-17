import { useLibraryStyles } from '../discovery/libraryStyles';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

const useExtraStyles = createThemedStyles(color => {
  const ink = color('#181818', 'ink');
  const paper = color('#fff', 'surface');
  const accent = color('#078762', 'accent');
  const wash = color('#e7f5ee', 'accentSoft');
  const line = color('#e2e8e6', 'border');
  return {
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

export function useNotesStyles() {
  return { ...useLibraryStyles(), ...useExtraStyles() };
}
