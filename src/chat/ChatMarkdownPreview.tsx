import { createThemedStyles } from '../theme/styles';
import { t, useLanguage } from '../i18n';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SheetInset, SheetScrollView } from '../components/SheetScrollView';
import { ChatCodeBlock } from './ChatCodeBlock';
import { CopyTextButton } from './CopyTextButton';
import { ChatMarkdown } from './Markdown';
import { palette, useStyles } from './styles';
import { textMetrics } from '../theme/text';

const PREVIEW_MODES = [{ value: 'preview', get label() { return t("client.chat.preview"); } }, { value: 'source', get label() { return t("client.chat.source"); } }] as const;

export function ChatMarkdownPreview({ text, documentPath, line, source: controlledSource }: {
  text: string; documentPath?: string; line?: number; source?: boolean;
}) {
  const previewStyles = usePreviewStyles();
  const styles = useStyles();
  useLanguage();
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const source = controlledSource ?? mode === 'source';
  return <View style={previewStyles.container}>
    {controlledSource === undefined && <SheetInset style={previewStyles.toolbar}>
      <View style={previewStyles.tabs} accessibilityRole="tablist">
        {PREVIEW_MODES.map(item => <Pressable key={item.value} accessibilityRole="tab"
          accessibilityState={{ selected: mode === item.value }} onPress={() => setMode(item.value)}
          style={[previewStyles.tab, mode === item.value && previewStyles.selectedTab]}>
          <Text style={previewStyles.tabText}>{item.label}</Text>
        </Pressable>)}
      </View>
      <CopyTextButton text={text} label={t("client.chat.copySource")} variant="labeled" />
    </SheetInset>}
    <SheetScrollView key={String(source)} style={previewStyles.scroll} contentContainerStyle={previewStyles.content}>
      {!!line && <Text style={styles.subtitle}>{t("client.shared.referencedLine", { line })}</Text>}
      {source && <ChatCodeBlock text={text} label={t("client.chat.source")} language="markdown"
        lineNumbers copyLabel={t("client.chat.copySource")} />}
      {!source && (text.trim()
        ? <ChatMarkdown text={text} documentPath={documentPath} fileCitations={false} />
        : <Text style={styles.subtitle}>{t("client.chat.emptyFile")}</Text>)}
    </SheetScrollView>
  </View>;
}

const usePreviewStyles = createThemedStyles((color) => ({
  container: { flex: 1, minHeight: 0 },
  scroll: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
    gap: 4, paddingHorizontal: 12 },
  tabs: { flexDirection: 'row', gap: 4 },
  tab: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10 },
  selectedTab: { backgroundColor: color('#e3f3ed', 'canvas') },
  tabText: { ...textMetrics(14, 21), color: color(palette.green, 'accent'), fontWeight: '700' },
  content: { paddingTop: 4, paddingBottom: 20 },
}));
