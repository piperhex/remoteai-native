import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { RTCPeerConnection as NativePeerConnection } from 'react-native-webrtc';
import { chatSocketUrl } from '../../../vendor/shared/remote-chat/protocol';
import { RtcPeer } from '../../../vendor/shared/remote-chat/rtcPeer';
import type { TabletCapabilities } from '../../../vendor/shared/remote-desktop/tablet';
import { isCurrentSession, onSessionChange } from '../../api/sessionStore';
import { refreshSession } from '../../api/adminSession';
import type { AuthSession } from '../../types';
import type { DisplaySession } from './tabletInvitations';
import { TabletChannel } from './tabletChannel';
import { TabletViewer } from './TabletViewer';

const keyName = 'remoteai.tablet.identity.v1';
let creating: Promise<string> | undefined;

async function loadIdentity() {
  const saved = await SecureStore.getItemAsync(keyName);
  if (saved) return saved;
  const key = bytesToHex(getRandomBytes(32));
  await SecureStore.setItemAsync(keyName, key);
  return key;
}

const bridge = NativeModules.DesktopWindow as { tabletDisplayInfo?(): Promise<TabletCapabilities> } | undefined;
export function TabletReceiver({ session, deviceId }: { session: AuthSession; deviceId: string }) {
  const [viewer, show] = useState<DisplaySession>();
  const channel = useRef<TabletChannel>(undefined);
  const close = useCallback(() => channel.current?.close(), []);
  const fail = useCallback((reason: string) => channel.current?.close(reason), []);

  useEffect(() => {
    if (!deviceId || !bridge?.tabletDisplayInfo || Platform.OS !== 'android') return;
    const capabilities = bridge.tabletDisplayInfo.bind(bridge);
    const url = new URL(chatSocketUrl(session.baseUrl));
    if (url.username || url.password || (url.protocol !== 'wss:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return;
    let active = true;
    let foreground = AppState.currentState === 'active';
    const current = () => active && isCurrentSession(session);
    const start = async () => {
      creating ??= loadIdentity().finally(() => { creating = undefined; });
      const key = await creating;
      if (!current()) return;
      const receiver = new TabletChannel({
        url: url.toString(), deviceId, identity: hexToBytes(key), random: getRandomBytes,
        token: () => {
          if (!current()) throw new Error('ended');
          return session.accessToken;
        },
        refresh: async () => { if (current()) await refreshSession(session); },
        createPeer: options => new RtcPeer(options, () =>
          new NativePeerConnection({ iceServers: options.iceServers }) as unknown as RTCPeerConnection),
        capabilities,
        display: value => { if (current()) show(value); },
      });
      channel.current = receiver;
      receiver.start(foreground);
    };
    const stop = () => {
      active = false;
      channel.current?.stop();
      channel.current = undefined;
      show(undefined);
    };
    const remove = onSessionChange(() => { if (!isCurrentSession(session)) stop(); });
    const subscription = AppState.addEventListener('change', state => {
      foreground = state === 'active';
      channel.current?.setForeground(foreground);
    });
    void start().catch(stop);
    return () => { subscription.remove(); remove(); stop(); };
  }, [session, deviceId]);

  return viewer ? <TabletViewer key={viewer.stream.id} {...viewer} close={close} fail={fail} /> : null;
}
