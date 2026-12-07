import { useEffect, useState } from 'react';
import { NativeModules, Platform } from 'react-native';

let applied: string | null = null;
let queue: Promise<void> = Promise.resolve();
function configure(endpoint: string | null) {
  const change = queue.then(async () => {
    if (endpoint === applied) return;
    const bridge = NativeModules.BrowserMappingRoutes;
    if (!bridge?.profileProxy) throw new Error('Browser proxy unavailable');
    await bridge.profileProxy(endpoint);
    applied = endpoint;
  });
  queue = change.catch(() => {});
  return change;
}

export function useBrowserProfileNetwork(endpoint: string | undefined) {
  const target = endpoint || null;
  const [state, setState] = useState<{ endpoint: string | null; failed: boolean }>();
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    void configure(target).then(
      () => { if (active) setState({ endpoint: target, failed: false }); },
      () => { if (active) setState({ endpoint: target, failed: true }); },
    );
    return () => { active = false; };
  }, [target]);
  useEffect(() => () => {
    if (Platform.OS === 'android') void configure(null).catch(() => {});
  }, []);
  if (Platform.OS !== 'android') {
    const failed = !!target && !NativeModules.BrowserMappingRoutes?.supported;
    return { ready: !failed, failed };
  }
  return { ready: state?.endpoint === target && !state.failed, failed: state?.endpoint === target && state.failed };
}
