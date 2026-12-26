import { createThemedStyles } from '../theme/styles';
import { t, useLanguage } from '../i18n';
import { useMemo, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { Pressable, Text, View } from 'react-native';
import { HtmlPreviewDocument } from './html/HtmlPreviewDocument';
import type { HtmlFileContext } from './html/HtmlPreparation';
import { SheetScrollView } from '../components/SheetScrollView';
import { ChatCodeBlock } from './ChatCodeBlock';
import { hasLongCodeLine } from './codeHighlight';
import { textMetrics } from '../theme/text';
import { filePreviewKind } from '../../vendor/shared/file-preview/kinds';

const PREVIEW_MODES = [{ value: 'preview', get label() { return t("client.chat.preview"); } }, { value: 'source', get label() { return t("client.downloads.source"); } }] as const;

export function isHtmlPath(path: string) {
  return filePreviewKind(path) === 'html';
}

export function ChatHtmlPreview({ text, context, source: controlledSource }: {
  text: string; context?: HtmlFileContext; source?: boolean;
}) {
  const styles = useStyles();
  useLanguage();
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const source = controlledSource ?? mode === 'source';
  const wrapSource = useMemo(() => source && hasLongCodeLine(text), [source, text]);
  // Replace both WebViews together so late media from an old file cannot enter the next preview.
  const documentId = useMemo(() => randomUUID(), [text, context?.path, context?.threadId, context?.client]);
  const [failedId, setFailedId] = useState<string>();
  const failed = failedId === documentId;
  return <View style={styles.container}>
    {controlledSource === undefined && <View style={styles.tabs} accessibilityRole="tablist">
      {PREVIEW_MODES.map(item => <Pressable key={item.value} accessibilityRole="tab"
        accessibilityState={{ selected: mode === item.value }} onPress={() => setMode(item.value)}
        style={[styles.tab, mode === item.value && styles.selectedTab]}>
        <Text style={styles.tabText}>{item.label}</Text>
      </Pressable>)}
    </View>}
    {source && <SheetScrollView style={styles.content}>
      <ChatCodeBlock text={text} label={t("client.mobile.fullText")} language="html" lineNumbers
        defaultWrap={wrapSource} copyLabel={t("client.chat.copyFileContents")} />
    </SheetScrollView>}
    {!source && failed && <View style={styles.notice}>
      <Text accessibilityRole="alert" style={styles.message}>{t("client.mobile.pageUnavailableTryAgainOrViewTheSource")}</Text>
      <Pressable accessibilityRole="button" onPress={() => setFailedId(undefined)} style={styles.tab}>
        <Text style={styles.tabText}>{t("client.mobile.retryPreview")}</Text>
      </Pressable>
    </View>}
    {!source && !failed && <HtmlPreviewDocument key={documentId} text={text} context={context}
      onError={() => setFailedId(documentId)} />}
  </View>;
}

const useStyles = createThemedStyles((color) => ({
  container: { flex: 1, minHeight: 0 },
  content: { flex: 1, backgroundColor: color('#fff', 'surface') },
  tabs: { flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingBottom: 4 },
  tab: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10 },
  selectedTab: { backgroundColor: color('#e3f3ed', 'canvas') },
  tabText: { ...textMetrics(14, 21), color: color('#0b8065', 'accent'), fontWeight: '700' },
  notice: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  message: { ...textMetrics(14, 21), maxWidth: 400, color: color('#708078', 'muted'), textAlign: 'center' },
}));
