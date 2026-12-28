import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { isPresentation } from '../../vendor/shared/file-preview/office/format';
import type { BrowserFileAddress } from '../../vendor/shared/file-preview/resourceAddress';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { PresentationPage } from '../discovery/PresentationPage';
import { t, useLanguage } from '../i18n';
import { LoungeFilePreviewContent } from '../lounge/LoungeFilePreviewContent';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { NativeBrowserResource } from './browserTabs';
import { setPresentationDirty } from './presentationDiscard';
import { pickBrowserFile, type BrowserFileContent } from './pickBrowserFile';

function ChooseFile({ name, select }: { name: string; select: (file: BrowserFileContent) => void }) {
  const labels = marketText(useLanguage());
  const styles = useStyles();
  const [status, setStatus] = useState<'loading' | 'mismatch' | 'unavailable'>();
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);
  const choose = async () => {
    if (pending.current) return;
    const controller = pending.current = new AbortController();
    setStatus('loading');
    try {
      const result = await pickBrowserFile(name, controller.signal);
      if (controller.signal.aborted) return;
      if (result && typeof result !== 'string') select(result);
      else setStatus(result);
    } catch {
      if (!controller.signal.aborted) setStatus('unavailable');
    } finally { pending.current = undefined; }
  };
  const loading = status === 'loading';
  return <View style={styles.panel}>
    <Ionicons name="document-text-outline" size={32} color={styles.name.color} />
    <Text style={styles.name}>{name}</Text>
    <Pressable accessibilityRole="button" disabled={loading} onPress={choose} style={styles.button}>
      <Text style={styles.label}>{t(loading ? 'client.projectBrowser.loading' : 'client.cliImport.chooseFile')}</Text>
    </Pressable>
    {status && !loading && <Text accessibilityRole="alert" style={styles.message}>
      {status === 'mismatch' ? labels('market.selectItem', { name }) : t('client.filePreview.unavailable')}
    </Text>}
  </View>;
}

/** Keep the granted bytes in the live tab across reloads and renderer eviction. */
export function localFileResource({ url, name }: BrowserFileAddress): NativeBrowserResource {
  let selected: BrowserFileContent | undefined;
  const onDirtyChange = (dirty: boolean) => setPresentationDirty(resource, dirty);
  function Preview({ active, close }: { active: boolean; close: () => void }) {
    const [file, setFile] = useState(selected);
    if (!file) return <ChooseFile name={name} select={value => { selected = value; setFile(value); }} />;
    if (isPresentation(name)) return <PresentationPage initial={file} active={active} onBack={close}
      onDirtyChange={onDirtyChange} />;
    return <LoungeFilePreviewContent file={file} bytes={file.bytes} source={url.href} />;
  }
  const resource: NativeBrowserResource = { url: url.href, title: name, render: props => <Preview {...props} /> };
  return resource;
}

const useStyles = createThemedStyles(color => ({
  panel: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24,
    backgroundColor: color('#fff', 'surface') },
  name: { ...textMetrics(14, 20), textAlign: 'center', color: color('#667085', 'muted'), fontWeight: '700' },
  button: { backgroundColor: color('#08795d', 'accent'), paddingHorizontal: 12, paddingVertical: 4,
    minHeight: 32, justifyContent: 'center', borderRadius: 6 },
  label: { ...textMetrics(14, 20), textAlign: 'center', color: color('#fff', 'canvas') },
  message: { ...textMetrics(14, 20), maxWidth: 400, textAlign: 'center', color: color('#667085', 'muted') },
}));
