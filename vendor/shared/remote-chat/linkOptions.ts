import type { ConnectionMode, IceServer, PeerFactory, RpcMessage } from './protocol';
import type { PacketCipherFactory } from './packetCipher';

export interface LinkOptions {
  directPaths?: import('./p2pSettings').DirectPaths;
  attempts?: import('./connectionAttempts').ConnectionAttempts;
  /** Prefer relay on startup while allowing a verified direct path to take over if relay is silent. */
  startOnRelay?: boolean;
  /** Short transfers can use the first verified path and promote a faster direct path on its first reply. */
  raceDirectOnStart?: boolean;
  binaryBulk?: boolean;
  /** Older native file writers can opt out until their ordered receive queue is installed. */
  parallelP2p?: boolean;
  /** Adapters requiring an independent ICE peer can keep the fileConnectionV1 behavior. */
  sharedBulk?: boolean;
  bulkRelay?: import('./bulkTransport').BulkRelay;
  directEndpoints?: (value?: import('./connectionEndpoints').ConnectionEndpoints) => void;
  sessionId: string;
  desktop: boolean;
  secret: Uint8Array;
  publicKey?: string;
  iceServers: IceServer[];
  nativeTraversal?: import('./nativePath').NativeTraversalConfig;
  createNativePath?: import('./nativePath').NativePathFactory;
  createPeer: PeerFactory;
  createPacketCipher?: PacketCipherFactory;
  createSessionCipher?: import('./nativeSessionCipher').SessionCipherFactory;
  createPacketCompression?: import('./packetCompression').PacketCompressionFactory;
  signal: (message: object) => void;
  relayBuffered: () => number;
  message: (message: RpcMessage) => void;
  mode: (mode: ConnectionMode) => void;
  error: (message: string) => void;
  transportVersion?: number;
  reconnectRelay?: () => void;
  diagnosticsEnabled?: () => boolean;
}
