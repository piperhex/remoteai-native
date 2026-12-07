const fs = require('node:fs');
const path = require('node:path');

const manifest = require.resolve('react-native-webview/package.json');
if (require(manifest).version !== '13.13.5') throw new Error('Review private profiles for this WebView version.');
const root = path.dirname(manifest);
const android = 'android/src/main/java/com/reactnativecommunity/webview/';
function patch(file, before, after) {
  const target = path.join(root, file);
  const source = fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n');
  if (source.includes(after)) return;
  if (source.split(before).length !== 2) throw new Error(`Review private browsing in ${file}`);
  fs.writeFileSync(target, source.replace(before, () => after));
}

fs.copyFileSync(path.join(__dirname, 'webview-private/PrivateBrowserProfile.java'),
  path.join(root, android, 'PrivateBrowserProfile.java'));
const impl = android + 'RNCWebViewManagerImpl.kt';
patch(android + 'RNCWebView.java', '    RNCWebViewClient mRNCWebViewClient;',
  '    PrivateBrowserProfile privateBrowserProfile;\n    RNCWebViewClient mRNCWebViewClient;');
patch(android + 'RNCWebView.java', '        super.destroy();',
  '        super.destroy();\n        if (privateBrowserProfile != null) privateBrowserProfile.release();');
patch(impl, '        return RNCWebView(context)', '        PrivateBrowserProfile.sweepAfterRestart()\n        return RNCWebView(context)');
const begin = '        // Remove all previous cookies';
const end = '        view.settings.saveFormData = false;';
const current = fs.readFileSync(path.join(root, impl), 'utf8').replaceAll('\r\n', '\n');
if (current.includes(begin)) patch(impl, current.slice(current.indexOf(begin), current.indexOf(end, current.indexOf(begin)) + end.length),
  '        if (view.privateBrowserProfile == null) view.privateBrowserProfile = PrivateBrowserProfile()\n'
  + '        view.privateBrowserProfile?.attach(view)');
else if (!current.includes('view.privateBrowserProfile?.attach(view)')) throw new Error('Review Android private profile setup.');
const load = '    private fun loadSource(viewWrapper: RNCWebViewWrapper, source: ReadableMap?) {\n        val view = viewWrapper.webView';
patch(impl, load, load + '\n        if (view.privateBrowserProfile?.ready() == false) {\n'
  + '            view.rncWebViewClient?.onReceivedError(view, -27842, "private-profile", source?.getString("uri") ?: "")\n'
  + '            return\n        }');
patch(android + 'RNCWebChromeClient.java', '        final WebView newWebView = new WebView(view.getContext());',
  '        RNCWebView opener = (RNCWebView) view;\n'
  + '        if (opener.privateBrowserProfile != null) return opener.privateBrowserProfile.openWindow(opener, resultMsg);\n'
  + '        final WebView newWebView = new WebView(view.getContext());');
patch('apple/RNCWebViewImpl.m', '    wkWebViewConfig.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];\n  } else if (_cacheEnabled)',
  '    static __weak WKWebsiteDataStore *session;\n'
  + '    WKWebsiteDataStore *store = session ?: [WKWebsiteDataStore nonPersistentDataStore];\n'
  + '    if (@available(iOS 17.0, macOS 14.0, *)) {\n'
  + '      store.proxyConfigurations = WKWebsiteDataStore.defaultDataStore.proxyConfigurations;\n    }\n'
  + '    session = store;\n    wkWebViewConfig.websiteDataStore = store;\n  } else if (_cacheEnabled)');
