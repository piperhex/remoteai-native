- (WKWebsiteDataStore *)managedWebsiteDataStore {
  if (!_managedBrowserStore.length) return nil;
  NSData *data = [_managedBrowserStore dataUsingEncoding:NSUTF8StringEncoding];
  NSArray *parts = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (parts.count != 3) return nil;
  NSData *key = [parts[0] dataUsingEncoding:NSUTF8StringEncoding];
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(key.bytes, (CC_LONG)key.length, digest);
  NSUUID *identifier = [[NSUUID alloc] initWithUUIDBytes:digest];
  WKWebsiteDataStore *store;
  if ([parts[1] boolValue]) {
    static NSMapTable *sessions;
    if (!sessions) sessions = [NSMapTable strongToWeakObjectsMapTable];
    store = [sessions objectForKey:identifier] ?: WKWebsiteDataStore.nonPersistentDataStore;
    [sessions setObject:store forKey:identifier];
  } else if (@available(iOS 17.0, macOS 14.0, *)) {
    store = [WKWebsiteDataStore dataStoreForIdentifier:identifier];
  } else { return nil; }
  if (@available(iOS 17.0, macOS 14.0, *)) {
    NSArray *mappings = WKWebsiteDataStore.defaultDataStore.proxyConfigurations;
    NSString *proxy = parts[2];
    if (proxy.length) {
      NSURL *url = [NSURL URLWithString:proxy];
      if (!url.host.length || url.port.integerValue < 1 || url.port.integerValue > UINT16_MAX) return nil;
      nw_endpoint_t endpoint = nw_endpoint_create_host(url.host.UTF8String, url.port.stringValue.UTF8String);
      nw_proxy_config_t config;
      if ([url.scheme isEqualToString:@"http"]) config = nw_proxy_config_create_http_connect(endpoint, NULL);
      else if ([url.scheme isEqualToString:@"socks5"]) config = nw_proxy_config_create_socksv5(endpoint);
      else return nil;
      if (!config) return nil;
      store.proxyConfigurations = [(mappings ?: @[]) arrayByAddingObject:config];
    } else { store.proxyConfigurations = mappings ?: @[]; }
  } else if ([parts[2] length]) { return nil; }
  return store;
}
