import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export const accountColors = {
  canvas: '#f5fcfa',
  ink: '#101125',
  muted: '#7b819e',
  green: '#009f70',
  mint: '#e3faf2',
  blue: '#0785ff',
  paleBlue: '#e0f1ff',
  orange: '#f77b12',
  paleOrange: '#fff0e3',
  track: '#eaf0ef',
  danger: '#dc5c55',
  warning: '#d89a32',
};

export const useStyles = createThemedStyles((color) => ({
  page: { flex: 1, backgroundColor: color(accountColors.canvas, 'canvas') },
  accountError: { ...textMetrics(14, 20), color: color(accountColors.danger, 'danger'), marginBottom: 12 },
  scroll: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32 },
  overview: {
    padding: 10, paddingTop: 20, borderRadius: 12, backgroundColor: color('#bbf6e6', 'accentSoft'),
    experimental_backgroundImage:
      `linear-gradient(110deg, ${color('#e1fcf3', 'accentSoft')} 0%, ${color('#78efd2', 'surface')} 100%)`,
  },
  headingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, paddingHorizontal: 6 },
  heading: { ...textMetrics(16, 21), flex: 1, color: color('#404963', 'ink'), fontWeight: '700' },
  privacyButton: { minWidth: 36, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  overviewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'stretch' },
  stat: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, borderRadius: 10, backgroundColor: color('rgba(255,255,255,0.7)', 'elevated'), padding: 10,
  },
  statContent: { flexShrink: 1, minWidth: 0 },
  statValue: { ...textMetrics(22, 27), color: color(accountColors.ink, 'ink'), fontWeight: '700' },
  statLabel: { ...textMetrics(12, 16), color: color(accountColors.muted, 'muted'), marginTop: 2 },
  actions: { flex: 1.1, minWidth: 104, gap: 6 },
  actionsBelow: { flexDirection: 'row', flexBasis: '100%' },
  pairedAction: { flex: 1, minWidth: 0 },
  action: {
    minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 5, borderRadius: 9, paddingHorizontal: 5, paddingVertical: 8,
  },
  consume: { backgroundColor: color('rgba(255,255,255,0.8)', 'elevated') },
  consumeText: {
    ...textMetrics(12, 17), flexShrink: 1, textAlign: 'center',
    color: color(accountColors.muted, 'muted'), fontWeight: '600',
  },
  refresh: {
    backgroundColor: accountColors.green,
    experimental_backgroundImage: 'linear-gradient(110deg, #00be95 0%, #00976a 100%)',
  },
  refreshText: {
    ...textMetrics(11, 16), flexShrink: 1, textAlign: 'center', color: '#fff', fontWeight: '700',
  },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingVertical: 12 },
  toolbarControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8,
    maxWidth: '100%', marginLeft: 'auto', flexWrap: 'wrap' },
  updated: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5 },
  updatedText: { ...textMetrics(12, 16), flexShrink: 1, color: color(accountColors.muted, 'muted') },
  add: {
    minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingHorizontal: 12, borderRadius: 10, backgroundColor: color('#fff', 'surface'),
  },
  addText: { ...textMetrics(14, 20), color: color(accountColors.green, 'accent'), fontWeight: '700', flexShrink: 1 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: color('#fff', 'surface'), borderRadius: 12, padding: 12, marginBottom: 12,
    shadowColor: '#347d69', shadowOpacity: 0.06, shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12, elevation: 1,
  },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  badge: { maxWidth: 86, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  plan: { fontSize: 13, fontWeight: '700' },
  email: { flex: 1, minWidth: 0, color: color(accountColors.ink, 'ink'), fontSize: 17, fontWeight: '700' },
  cardContent: { flex: 1, minWidth: 0 },
  usage: { minWidth: 0 },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 9, borderRadius: 6, overflow: 'hidden', backgroundColor: color(accountColors.track, 'elevated') },
  fill: { height: '100%', borderRadius: 6 },
  remaining: { minWidth: 38, fontSize: 14, fontWeight: '600', textAlign: 'right' },
  reset: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  resetText: { flex: 1, color: color(accountColors.muted, 'muted'), fontSize: 12, lineHeight: 18 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
}));
