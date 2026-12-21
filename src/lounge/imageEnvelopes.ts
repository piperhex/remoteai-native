import { fromByteArray } from 'base64-js';
import { NativeModules } from 'react-native';
import type { SealImageBoxes } from '../../vendor/shared/lounge/imagePreviewCipher';

interface Codec {
  call(request: string): Promise<string>;
  packetCodec?(request: string): Promise<string>;
}

// Keep a full room's key agreement off the JS thread. Never log request or reply contents.
export const sealImageBoxes: SealImageBoxes = async ({ secret, root, nonce, aad, targets }) => {
  const codec = NativeModules.ChatConnectivity as Codec | undefined;
  if (!codec) return;
  const call = codec.packetCodec ?? codec.call;
  const request = {
    secret: fromByteArray(secret), root: fromByteArray(root), nonce: fromByteArray(nonce),
    aad: fromByteArray(aad), targets,
  };
  const reply = JSON.parse(await call(JSON.stringify({ operation: 'image-preview', request })));
  if (!reply?.error) return reply?.data;
};
