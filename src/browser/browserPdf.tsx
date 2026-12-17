import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { toByteArray } from 'base64-js';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { PREVIEW_BYTE_LIMIT } from '../../vendor/shared/file-preview/kinds';
import { fileResourceUrl } from '../../vendor/shared/file-preview/resourceAddress';
import { DocumentPreview } from '../components/DocumentPreview';
import { Toast } from '../components/AppToast';
import type { BrowserDownloadRequest } from '../downloads/browserDownload';
import type { BrowserExport, BrowserExportMetadata } from '../downloads/browserExport';
import { downloadManager } from '../downloads/manager';
import { useStyles } from '../downloads/styles';
import { t, useLanguage } from '../i18n';
import type { NativeBrowserResource } from './browserTabs';
import { capturePdf, pdfName, websitePdf, type CachedPdf } from './browserPdfCache';

type Open = (resource: NativeBrowserResource) => void;

async function save(owner: string, pdf: CachedPdf) {
  const file = await downloadManager.beginBrowserExport(owner, pdf.metadata);
  try { await file.copy(pdf.file); await file.finish(); }
  catch (error) { await file.discard(); throw error; }
  Toast.success(t('client.downloads.addedToDownloads'));
}

function LargePdf({ name, download }: { name: string; download: 'saved' | (() => Promise<void>) }) {
  const styles = useStyles();
  const [state, setState] = useState<'saving' | 'saved'>();
  const saved = state === 'saved' || download === 'saved';
  const label = saved ? t('client.downloads.addedToDownloads') : t('client.downloads.download', { name });
  return <View style={styles.preview}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={saved || !!state}
      style={[styles.button, { alignSelf: 'flex-end', margin: 8 }]} onPress={() => {
        if (typeof download !== 'function' || state) return;
        setState('saving');
        void download().then(() => setState('saved')).catch(() => {
          setState(undefined); Toast.fail(t('client.downloads.downloadFailed'));
        });
      }}>
      <Ionicons name={saved ? 'checkmark' : 'download-outline'} color={styles.buttonText.color} size={18} />
    </Pressable>
    <Text style={styles.text}>{t('client.filePreview.tooLarge')}</Text>
  </View>;
}

type LoadPdf = (signal: AbortSignal) => Promise<CachedPdf>;
function pdfResource(owner: string, name: string, load: LoadPdf): NativeBrowserResource {
  const controller = new AbortController();
  const loading = load(controller.signal);
  // Opening can race a tab being closed before the renderer mounts.
  void loading.catch(() => undefined);
  let saved = false;
  let pending: Promise<void> | undefined;
  const download = () => pending ??= loading.then(pdf => save(owner, pdf)).then(() => { saved = true; })
    .catch(error => { pending = undefined; throw error; });
  function Reader() {
    useLanguage();
    const styles = useStyles();
    const [bytes, setBytes] = useState<Uint8Array>();
    const [failed, setFailed] = useState(false);
    const [large, setLarge] = useState(false);
    useEffect(() => {
      let current = true;
      void loading.then(async pdf => {
        if (!current) return;
        if (pdf.metadata.size > PREVIEW_BYTE_LIMIT) { setLarge(true); return; }
        const data = await ReactNativeBlobUtil.fs.readFile(pdf.file, 'base64');
        if (current) setBytes(toByteArray(data));
      }).catch(() => { if (current) setFailed(true); });
      return () => { current = false; };
    }, []);
    const action = saved ? 'saved' : download;
    if (large) return <LargePdf name={name} download={action} />;
    if (!bytes) return <Text style={styles.text}>
      {t(failed ? 'client.filePreview.unavailable' : 'client.projectBrowser.loading')}</Text>;
    return <DocumentPreview file={{ name, mime: 'application/pdf' }} bytes={bytes} download={action} />;
  }
  return { url: fileResourceUrl(`/Downloads/${name}`), title: name, render: () => <Reader />,
    release: () => {
      controller.abort();
      void loading.then(async pdf => {
        await pending?.catch(() => undefined);
        await pdf.discard();
      }, () => undefined).catch(() => console.warn('Could not release temporary PDF'));
    } };
}

export function beginPageFile(owner: string, metadata: BrowserExportMetadata, open: Open): Promise<BrowserExport> {
  const name = pdfName(metadata.name, metadata.mimeType);
  if (!name) return downloadManager.beginBrowserExport(owner, metadata);
  return capturePdf({ ...metadata, name }, pdf => open(pdfResource(owner, name, async () => pdf)));
}

export function openWebsitePdf(owner: string, request: BrowserDownloadRequest, open: Open) {
  const pdf = websitePdf(owner, request);
  if (!pdf) return false;
  open(pdfResource(owner, pdf.name, pdf.load));
  return true;
}
