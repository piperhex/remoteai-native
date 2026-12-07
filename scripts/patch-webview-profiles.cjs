const fs = require('node:fs');
const path = require('node:path');
const root = path.dirname(require.resolve('react-native-webview/package.json'));
if (require(path.join(root, 'package.json')).version !== '13.13.5') throw new Error('Review browser profile integration.');
const android = 'android/src/main/java/com/reactnativecommunity/webview/';
function insert(file, anchor, code) {
  const target = path.join(root, file);
  const source = fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n');
  if (source.includes(code)) return;
  if (source.split(anchor).length !== 2) throw new Error('Review profile hook in ' + file);
  fs.writeFileSync(target, source.replace(anchor, () => code + '\n' + anchor));
}
function copy(source, target) { fs.copyFileSync(path.join(__dirname, 'webview-private', source), path.join(root, target)); }
copy('ManagedBrowserStore.java', android + 'ManagedBrowserStore.java');
copy('ManagedBrowserStore.inc', 'apple/RemoteAiManagedBrowserStore.inc');
insert('src/RNCWebViewNativeComponent.ts', '  mappingCertificatePolicy?: string;', '  managedBrowserStore?: string;');
for (const arch of ['oldarch', 'newarch']) {
  const manager = 'android/src/' + arch + '/com/reactnativecommunity/webview/RNCWebViewManager.java';
  const override = arch === 'newarch' ? '    @Override\n' : '';
  insert(manager, override + '    @ReactProp(name = "mappingCertificatePolicy")',
    override + '    @ReactProp(name = "managedBrowserStore")\n' +
    '    public void setManagedBrowserStore(RNCWebViewWrapper wrapper, @Nullable String settings) {\n' +
    '        wrapper.getWebView().managedSettings = settings;\n    }\n');
}
insert(android + 'RNCWebView.java', '    PrivateBrowserProfile privateBrowserProfile;',
  '    String managedSettings;\n    ManagedBrowserStore managedBrowserStore;');
insert(android + 'RNCWebView.java', '        if (privateBrowserProfile != null) privateBrowserProfile.release();',
  '        if (managedBrowserStore != null) managedBrowserStore.release();');
insert(android + 'RNCWebChromeClient.java', '        if(mHasOnOpenWindowEvent) {', `        if (opener.managedBrowserStore != null && !opener.managedBrowserStore.attachPopup(newWebView)) {
            newWebView.destroy();
            return false;
        }`);
insert(android + 'RNCWebViewManagerImpl.kt', '        if (view.privateBrowserProfile?.ready() == false)', `        if (!view.managedSettings.isNullOrEmpty() && view.managedBrowserStore == null) {
            try { view.managedBrowserStore = ManagedBrowserStore.attach(view, view.managedSettings) }
            catch (error: Exception) {
                view.rncWebViewClient?.onReceivedError(view, -27843, "browser-profile", source?.getString("uri") ?: "")
                return
            }
        }`);
insert('apple/RNCWebViewManager.mm', 'RCT_EXPORT_VIEW_PROPERTY(mappingCertificatePolicy, NSString)',
  'RCT_EXPORT_VIEW_PROPERTY(managedBrowserStore, NSString)');
insert('apple/RNCWebView.mm', '    REMAP_WEBVIEW_STRING_PROP(mappingCertificatePolicy)',
  '    REMAP_WEBVIEW_STRING_PROP(managedBrowserStore)');
insert('apple/RNCWebViewImpl.h', '@property (nonatomic, copy) NSString * _Nullable mappingCertificatePolicy;',
  '@property (nonatomic, copy) NSString * _Nullable managedBrowserStore;');
const impl = 'apple/RNCWebViewImpl.m';
insert(impl, '#import <CommonCrypto/CommonDigest.h>', '#import <Network/Network.h>');
insert(impl, '#include "RemoteAiMappingCertificate.inc"', '#include "RemoteAiManagedBrowserStore.inc"');
insert(impl, '  if(self.useSharedProcessPool) {', `  if (_managedBrowserStore.length) {
    WKWebsiteDataStore *store = [self managedWebsiteDataStore];
    _managedStoreUnavailable = store == nil;
    wkWebViewConfig.websiteDataStore = store ?: WKWebsiteDataStore.nonPersistentDataStore;
  }`);
insert(impl, '  NSURL *_mappingMainURL;', '  BOOL _managedStoreUnavailable;');
insert(impl, '  // Check for a static html source first', `  if (_managedStoreUnavailable) {
    if (_onLoadingError) {
      NSMutableDictionary *event = [self baseEvent];
      event[@"code"] = @(-27843); event[@"description"] = @"browser-profile";
      _onLoadingError(event);
    }
    return;
  }`);
