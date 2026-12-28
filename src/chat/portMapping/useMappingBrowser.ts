import { useRef, useState } from 'react';
import { Keyboard, Linking } from 'react-native';
import type { WebView, WebViewNavigation } from 'react-native-webview';
import { t } from '../../i18n';
import { usePreviewActivity } from './usePreviewActivity';
import { browserInput } from '../../../vendor/shared/browser/addressInput';
import { browserFileAddress, isBrowserFileInput } from '../../../vendor/shared/file-preview/resourceAddress';
import { useBrowserFiles, type BrowserFiles } from './useBrowserFiles';
import { useNativeSearchEngine } from '../../browser/searchEngine';
import type { NativeBrowserResource } from '../../browser/browserTabs';

export function mappingBrowserUrl(address: string): string | undefined {
  const value = address.trim();
  if (!value || isBrowserFileInput(value)) return;
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[^/:]+:\d+(?:[/?#]|$)/.test(value);
  try {
    const url = new URL(withScheme ? value : `http://${value}`);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch { /* Keep invalid input available for correction. */ }
}

export function useMappingBrowser(initialUrl: string, resource?: NativeBrowserResource, files?: BrowserFiles) {
  const search = useNativeSearchEngine();
  const webview = useRef<WebView>(null);
  const opening = useRef(false);
  const editing = useRef(false);
  const [homeReturn, setHomeReturn] = useState<'goBack' | 'goForward' | undefined>();
  const startsAtResource = Boolean(resource && resource.url === initialUrl);
  const initialPage = startsAtResource || isBrowserFileInput(initialUrl) ? '' : initialUrl;
  const [homeVisible, setHomeVisible] = useState(!startsAtResource && !initialPage);
  const [resourceVisible, setResourceVisible] = useState(startsAtResource);
  const [pageBeforeFile, setPageBeforeFile] = useState(false);
  const [resourceGeneration, setResourceGeneration] = useState(0);
  const [source, setSource] = useState({ uri: initialPage });
  const [address, setAddress] = useState(startsAtResource ? initialUrl : initialPage);
  const [currentUrl, setCurrentUrl] = useState(initialPage);
  const [title, setTitle] = useState('');
  const [history, setHistory] = useState({ back: false, forward: false });
  const [error, setError] = useState('');
  const activity = usePreviewActivity();
  const local = useBrowserFiles(files, resource, url => {
    editing.current = false; Keyboard.dismiss(); setHomeVisible(false); setError('');
    setPageBeforeFile(!!currentUrl && (!resourceVisible || pageBeforeFile));
    setResourceVisible(true); setAddress(url);
  });
  const load = (url: string) => {
    // After Back or a redirect, resubmitting the last source would not change the native prop.
    if (url === source.uri) webview.current?.injectJavaScript(`window.location.assign(${JSON.stringify(url)}); true;`);
    else setSource({ uri: url });
  };
  const home = () => {
    Keyboard.dismiss(); editing.current = false; setError('');
    if (!homeVisible) setHomeReturn('goBack');
    setHomeVisible(true); setAddress('');
  };
  const navigate = (action: 'goBack' | 'goForward' | 'reload') => {
    editing.current = false;
    setError('');
    if (homeVisible) {
      if (action === homeReturn) {
        setHomeVisible(false); setAddress(resourceVisible ? resource!.url : currentUrl);
      }
      return;
    }
    if (resourceVisible && local.move(action)) return;
    if (resource && pageBeforeFile && action === (resourceVisible ? 'goBack' : 'goForward')) {
      setResourceVisible(!resourceVisible); setAddress(resourceVisible ? currentUrl : resource.url); return;
    }
    if (action === 'goBack' && (resourceVisible || !history.back && (!resource || pageBeforeFile))) {
      setHomeReturn('goForward'); setHomeVisible(true); setAddress(''); return;
    }
    if (resourceVisible) {
      if (action === 'reload') {
        const reload = () => setResourceGeneration(value => value + 1);
        if (resource?.beforeDiscard) resource.beforeDiscard(reload);
        else reload();
      }
      if (action === 'goForward' && currentUrl && !pageBeforeFile) {
        setResourceVisible(false); setAddress(currentUrl);
      }
      return;
    }
    if (resource && action === 'goBack' && !history.back) {
      setResourceVisible(true); setAddress(resource.url); return;
    }
    activity.onLoadStart(); webview.current?.[action]();
  };
  const submit = (value = address) => {
    const file = browserFileAddress(value);
    if (resource && (value.trim() === resource.url || file?.url.href === resource.url)) {
      editing.current = false; Keyboard.dismiss(); setHomeVisible(false); setError('');
      setAddress(resource.url); setResourceVisible(true); return;
    }
    if (file && local.open) return local.open(file, resourceVisible);
    if (isBrowserFileInput(value)) { setError(t('client.errorsCodexGui.invalidFilePathChooseTheFileAgain')); return; }
    const url = browserInput(value, search.engine, 'http:')?.href;
    if (!url) { setError(t('client.runtimeErrors.useAValidServerAddress')); return; }
    editing.current = false;
    Keyboard.dismiss();
    setHomeVisible(false);
    local.leave(); setPageBeforeFile(false); setResourceVisible(false);
    setAddress(url);
    setError(''); activity.onLoadStart();
    if (url === mappingBrowserUrl(currentUrl)) { webview.current?.reload(); return; }
    load(url);
  };
  const visit = (address: string) => {
    const url = mappingBrowserUrl(address);
    if (!url) return;
    Keyboard.dismiss(); setHomeVisible(false);
    local.leave(); setPageBeforeFile(false); setResourceVisible(false);
    if (url === mappingBrowserUrl(currentUrl)) { setAddress(url); return; }
    editing.current = false;
    setAddress(url); setError(''); activity.onLoadStart(); load(url);
  };
  const onNavigationStateChange = (state: WebViewNavigation) => {
    setHistory({ back: state.canGoBack, forward: state.canGoForward });
    if (!/^https?:\/\//i.test(state.url)) return;
    setCurrentUrl(state.url);
    if (!editing.current && !resourceVisible && !homeVisible) setAddress(state.url);
    setTitle(state.title);
    // Navigation reports are observations, not load requests. Replaying delayed reports through
    // source can alternate old and new pages indefinitely while a navigation is already in flight.
  };
  const openExternal = async () => {
    if (opening.current || !currentUrl || resourceVisible || homeVisible) return;
    opening.current = true;
    setError('');
    try { await Linking.openURL(currentUrl); }
    catch { setError(t('client.portForwarding.couldNotOpenTheBrowserPleaseTryAgain')); }
    finally { opening.current = false; }
  };
  const resetPage = () => {
    activity.reset();
    setHistory({ back: false, forward: false });
    setSource({ uri: currentUrl || source.uri });
  };
  const editAddress = (value: string) => { editing.current = true; setError(''); setAddress(value); };
  const forward = resourceVisible
    ? local.forward || !!currentUrl && !pageBeforeFile
    : pageBeforeFile || history.forward;
  const first = resourceVisible ? !local.back && !pageBeforeFile : (!resource || pageBeforeFile) && !history.back;
  return { webview, webUrl: currentUrl, source, address, setAddress: editAddress, searchEngine: search.engine,
    currentUrl: homeVisible ? '' : resourceVisible ? resource!.url : currentUrl,
    title: homeVisible ? '' : resourceVisible ? resource!.title : title,
    history: homeVisible ? { back: homeReturn === 'goBack', forward: homeReturn === 'goForward' }
      : { back: true, forward },
    atStart: !homeVisible && first,
    home, homeVisible, resourceVisible, resourceGeneration, error, activity,
    navigate, submit, visit, retry: (uri: string) => { setError(''); setSource({ uri }); },
    onNavigationStateChange, openExternal, resetPage };
}
