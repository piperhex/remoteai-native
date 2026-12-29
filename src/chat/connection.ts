import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { trustedHost, trustScope } from '../../vendor/shared/remote-chat/trustedHost';
import { NativeModules, Platform } from 'react-native';
import { nativeDownloadSocket } from './downloadSocket';
import { registerMappingStream } from './portMapping/streamBridge';
import { RTCPeerConnection as NativePeerConnection } from 'react-native-webrtc';
import { refreshSession } from '../api/client';
import { assertCurrentSession } from '../api/sessionStore';
import type { AuthSession } from '../types';
import { ChatConnection, type ConnectionEvents } from '../../vendor/shared/remote-chat/client/connection';
import { RtcPeer } from '../../vendor/shared/remote-chat/rtcPeer';
import { createNativePacketCipher } from './packetCipher';
import { createMobilePacketCompression } from './packetCompression';
import { createMobileNativePath } from './nativePath';
import type { PeerFactory } from '../../vendor/shared/remote-chat/protocol';

interface Options extends ConnectionEvents { documentChat?: boolean; session: AuthSession; deviceId: string }
const rtc: PeerFactory = peer => new RtcPeer(peer, () => (
  new NativePeerConnection({ iceServers: peer.iceServers }) as unknown as RTCPeerConnection));

export class MobileChatConnection extends ChatConnection {
  constructor({ session, documentChat, ...options }: Options) {
    super({ ...options, randomBytes: getRandomBytes, managePolicyMode: false,
      reuse: documentChat ? undefined : { scope: session, baseUrl: session.baseUrl, account: session.email },
      mappingStreamsEnabled: Platform.OS !== 'android' || !!registerMappingStream
        && NativeModules.ChatConnectivity?.bulkDuplexAvailable === true
        && typeof NativeModules.DownloadChatSocket?.sendBulk === 'function',
      registerMappingStream,
      parallelP2p: NativeModules.ChatConnectivity?.parallelP2p === true
        && (Platform.OS !== 'android' || NativeModules.FileDownloads?.parallelRecords === true),
      binaryBulk: Platform.OS === 'ios'
        || Platform.OS === 'android' && NativeModules.FileDownloads?.bulkBinaryAvailable === true,
      createSocket: Platform.OS === 'android' && NativeModules.DownloadChatSocket ? nativeDownloadSocket : undefined,
      createFileSocket: Platform.OS === 'android' && NativeModules.DownloadChatSocket ? nativeDownloadSocket : undefined,
      bulkFailure: (id, epoch, code) => { void NativeModules.FileDownloads?.failBulk(id, epoch, code); },
      verifyHostKey: trustedHost({ read: SecureStore.getItemAsync, save: SecureStore.setItemAsync },
        trustScope(session.baseUrl, options.deviceId)),
      createNativePath: createMobileNativePath,
      createPacketCipher: createNativePacketCipher,
      createPacketCompression: createMobilePacketCompression,
      clientInfo: { name: Platform.OS === 'android' ? Platform.constants.Model : 'iPhone / iPad',
        platform: Platform.OS === 'android' ? 'Android' : 'iOS' },
      authorize: async () => { assertCurrentSession(session); return session; },
      renewAuthorization: async () => { await refreshSession(session); },
      createPeer: rtc,
    });
  }
}
