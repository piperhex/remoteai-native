import { beforeEach, expect, it, vi } from 'vitest';
import { sealImageBoxes } from './imageEnvelopes';

const codec = vi.hoisted(() => ({ packetCodec: vi.fn(), call: vi.fn() }));
vi.mock('react-native', () => ({ NativeModules: { ChatConnectivity: codec } }));

const request = {
  secret: new Uint8Array(32).fill(7), root: new Uint8Array(32).fill(8),
  nonce: new Uint8Array(24).fill(9), aad: new TextEncoder().encode('test-binding'),
  targets: ['5dfedd3b6bd47f6fa28ee15d969d5bb0ea53774d488bdaf9df1c6e0124b3ef22'],
};
beforeEach(() => vi.clearAllMocks());

it('passes the complete envelope batch to the codec worker in the Rust ABI format', async () => {
  const data = { [request.targets[0]]: 'B/DXIW9A3kOJ56ky56n1Fpe/BoWErlbb2tos8eoMv7SEG4PX60w7btpgattNSzQ6' };
  codec.packetCodec.mockResolvedValueOnce(JSON.stringify({ data }));
  await expect(sealImageBoxes(request)).resolves.toEqual(data);
  expect(codec.call).not.toHaveBeenCalled();
  const encoded = JSON.parse(codec.packetCodec.mock.calls[0][0]);
  expect(encoded.operation).toBe('image-preview');
  expect(encoded.request.targets).toEqual(request.targets);
  for (const field of ['secret', 'root', 'nonce', 'aad'] as const) {
    expect(encoded.request[field]).toEqual(Buffer.from(request[field]).toString('base64'));
  }
});

it('allows the shared fallback when a previous native codec rejects the operation', async () => {
  codec.packetCodec.mockResolvedValueOnce(JSON.stringify({ error: 'unavailable' }));
  await expect(sealImageBoxes(request)).resolves.toBeUndefined();
});
