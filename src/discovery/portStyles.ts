import { StyleSheet } from 'react-native';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

export const usePortStyles = createThemedStyles(color => {
  const ink = color('#202623', 'ink');
  const muted = color('#68746f', 'muted');
  const surface = color('#fff', 'surface');
  const canvas = color('#f4f5f4', 'canvas');
  const borderColor = color('#dedfdf', 'border');
  const danger = color('#c43d3d', 'danger');
  const row = { flexDirection: 'row', alignItems: 'center' } as const;
  const divider = { borderBottomWidth: StyleSheet.hairlineWidth, borderColor };
  return {
    page: { flex: 1, backgroundColor: surface },
    header: { ...row, justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 2, gap: 12 },
    button: { minWidth: 40, minHeight: 42, alignItems: 'center', justifyContent: 'center' },
    title: { ...textMetrics(18, 24), color: ink, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
    device: { ...row, minHeight: 42, flexShrink: 1, gap: 6 },
    primary: { ...textMetrics(16, 20), color: ink, flexShrink: 1 },
    secondary: { ...textMetrics(14, 18), color: muted },
    search: { ...row, minHeight: 40, marginHorizontal: 12, marginTop: 4, paddingHorizontal: 10,
      borderRadius: 8, borderWidth: 1, borderColor, gap: 6 },
    input: { ...textMetrics(15, 22), flex: 1, color: ink, paddingHorizontal: 0 },
    tools: { ...row, ...divider, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: 8,
      paddingHorizontal: 12 },
    filters: { ...row, borderRadius: 8, backgroundColor: canvas, padding: 2 },
    filter: { minWidth: 54, paddingHorizontal: 8, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
    active: { backgroundColor: color('#fff', 'elevated'), borderRadius: 6, elevation: 1 },
    fold: { ...row, gap: 6, paddingHorizontal: 4, minHeight: 38 },
    control: { ...textMetrics(14, 18), color: ink },
    pressed: { opacity: .55 },
    port: { ...row, minHeight: 44, paddingHorizontal: 16, gap: 10, backgroundColor: canvas, paddingVertical: 7 },
    number: { ...textMetrics(16, 20), fontWeight: '700', fontVariant: ['tabular-nums'], color: ink },
    count: { ...textMetrics(13, 16), minWidth: 22, borderRadius: 12, textAlign: 'center',
      backgroundColor: color('#e6eae8', 'elevated'), color: muted, fontWeight: '600' },
    summary: { flex: 1, minWidth: 0 },
    badge: { paddingHorizontal: 7, borderRadius: 4, backgroundColor: color('#e2f5ed', 'accentSoft') },
    udpBadge: { backgroundColor: color('#e7f0ff', 'infoSoft') },
    tcp: { ...textMetrics(13, 16), fontWeight: '600', color: color('#16805d', 'accent') },
    udp: { color: color('#3174b6', 'info') },
    process: { ...row, ...divider, paddingRight: 16, paddingLeft: 42, paddingVertical: 8, gap: 6 },
    connector: { position: 'absolute', left: 25, top: 0, height: '50%', width: 10, borderLeftWidth: 1,
      borderBottomWidth: 1, borderBottomLeftRadius: 4, borderColor },
    binding: { ...row, flexWrap: 'wrap', columnGap: 8 },
    name: { ...textMetrics(16, 20), flexShrink: 1, color: ink, fontWeight: '500' },
    meta: { ...textMetrics(13, 16), color: muted, flexShrink: 1 },
    action: { minHeight: 44, maxWidth: '32%', justifyContent: 'center' },
    end: { ...textMetrics(14, 18), color: danger, textAlign: 'right' },
    status: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
    message: { ...textMetrics(16, 22), color: muted, maxWidth: 400, textAlign: 'center' },
    notice: { ...textMetrics(14, 20), paddingHorizontal: 16, color: color('#16805d', 'accent'),
      backgroundColor: color('#e2f5ed', 'accentSoft') },
    error: { color: danger, backgroundColor: color('#ffeded', 'dangerSoft') },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,.45)' },
    modal: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
    card: { width: '100%', maxWidth: 400, maxHeight: '90%', paddingVertical: 16, borderRadius: 12,
      backgroundColor: surface, gap: 8 },
    heading: { ...textMetrics(18, 24), fontWeight: '600', color: ink, paddingHorizontal: 20 },
    warning: { ...textMetrics(16, 22), color: ink, paddingHorizontal: 20 },
    actions: { ...row, flexWrap: 'wrap', justifyContent: 'flex-end', paddingHorizontal: 20, gap: 8 },
    choice: { minHeight: 40, paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor,
      justifyContent: 'center' },
    confirm: { borderColor: '#c43d3d', backgroundColor: '#c43d3d' },
    white: { color: '#fff' },
  };
});
