import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { t } from '../../i18n';
import { textMetrics } from '../../theme/text';
import { useThemeColor } from '../../theme/store';
import { HtmlPreparation, type HtmlFileContext, type PreparedHtml } from './HtmlPreparation';
import { findHtmlImageLink, type HtmlImageLink } from '../../../vendor/shared/file-preview/htmlImageLinks';
import type { HtmlMediaUpdate } from '../../../vendor/shared/file-preview/htmlMedia';
import { HtmlImagePreview } from './HtmlImagePreview';

export function HtmlPreviewDocument({ text, context, onError }: {
  text: string; context?: HtmlFileContext; onError: () => void;
}) {
  const color = useThemeColor();
  const viewer = useRef<WebView>(null);
  const [prepared, setPrepared] = useState<PreparedHtml>();
  const [loading, setLoading] = useState(true);
  const [image, setImage] = useState<HtmlImageLink | null>(null);
  const source = useMemo(() => ({ html: prepared?.html ?? text, baseUrl: 'about:blank' }), [prepared?.html, text]);
  const preparing = Boolean(context && !prepared);
  const status = { ...textMetrics(14, 21), maxWidth: 400, paddingHorizontal: 12, color: color('#708078', 'muted') };
  const publish = (message: HtmlMediaUpdate | { type: 'complete'; channel: string }) => {
    viewer.current?.injectJavaScript(`window.postMessage(${JSON.stringify(message)}, '*'); true;`);
  };
  const complete = (failed: boolean) => {
    if (!prepared) return;
    publish({ type: 'complete', channel: prepared.channel });
    setPrepared({ ...prepared, hasMedia: false, failed: prepared.failed || failed });
  };
  return <View style={{ flex: 1 }}>
    {context && (preparing || prepared?.hasMedia) && <HtmlPreparation text={text} context={context}
      prepared={setPrepared} startMedia={!loading} update={publish} complete={complete}
      fail={() => prepared ? complete(true) : onError()} />}
    {!loading && prepared?.hasMedia && <Text accessibilityLiveRegion="polite" style={status}>
      {t('client.chat.loadingImage')}</Text>}
    {prepared?.failed && <Text accessibilityRole="alert" style={status}>
      {t('client.filePreview.someHtmlAssetsUnavailable')}</Text>}
    {!preparing && <WebView ref={viewer} source={source} style={{ flex: 1 }} incognito
      // The untrusted page has no native message bridge or access to device files.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => {
        const link = findHtmlImageLink(prepared?.imageLinks, url);
        if (link && context) setImage(link);
        return url === 'about:blank' || url.startsWith('about:blank#');
      }}
      javaScriptEnabled domStorageEnabled={false} sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      setSupportMultipleWindows={false} javaScriptCanOpenWindowsAutomatically={false}
      geolocationEnabled={false} mediaCapturePermissionGrantType="deny" mediaPlaybackRequiresUserAction
      onLoadEnd={() => {
        if (loading && prepared && !prepared.hasMedia) publish({ type: 'complete', channel: prepared.channel });
        setLoading(false);
      }} onError={onError} />}
    {(preparing || loading) && <View style={{ position: 'absolute', inset: 0, alignItems: 'center',
      justifyContent: 'center', gap: 12, backgroundColor: color('#fff', 'surface') }}
      accessibilityLiveRegion="polite" accessibilityRole="progressbar" accessibilityLabel={t('client.chat.loadingFile')}>
      <ActivityIndicator size="large" color={color('#0b8065', 'accent')} />
      <Text style={{ ...textMetrics(14, 21), maxWidth: 400, color: color('#708078', 'muted') }}>
        {t('client.chat.loadingFile')}</Text>
    </View>}
    {image && context && <HtmlImagePreview link={image} context={context} close={() => setImage(null)} />}
  </View>;
}
