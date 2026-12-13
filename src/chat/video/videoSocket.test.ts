import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { VIDEO_CHUNK_BYTES } from '../../../vendor/shared/remote-chat/video';
import { serveVideoSocket } from './videoSocket';

const info = {
  id: '12345678-1234-4234-a234-123456789012', size: VIDEO_CHUNK_BYTES + 3, mimeType: 'video/mp4' as const,
};
const read = async (offset: number, length: number) => ({ offset, data: Buffer.alloc(length).toString('base64') });

function playerSocket() {
  const socket = Object.assign(new EventEmitter(), {
    setTimeout: vi.fn<(_delay: number, cancel: () => void) => void>(), end: vi.fn(), destroy: vi.fn(),
    write: vi.fn((_data: string | Buffer, _encoding: undefined, done: (error?: Error) => void) => done()),
  });
  const request = (source: typeof read, onError: (error: unknown) => void, offset = 0) => {
    serveVideoSocket(socket as unknown as Parameters<typeof serveVideoSocket>[0], { info, read: source }, onError);
    socket.emit('data', `GET /${info.id} HTTP/1.1\r\nRange: bytes=${offset}-\r\n\r\n`);
  };
  return { socket, request };
}

it('keeps the session playable when Android reports a broken pipe before the old range closes', async () => {
  const previous = playerSocket();
  const next = playerSocket();
  const onError = vi.fn();
  const source = vi.fn(read);
  previous.socket.write.mockImplementationOnce((_, __, done) => done())
    .mockImplementationOnce((_, __, done) => done(new Error('Broken pipe')));
  previous.request(source, onError);
  await setImmediate();
  expect(previous.socket.destroy).toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
  expect(source).toHaveBeenCalledTimes(1);
  previous.socket.emit('error', new Error('Broken pipe'));
  previous.socket.emit('close');
  next.request(source, onError, VIDEO_CHUNK_BYTES);
  await setImmediate();
  expect(source).toHaveBeenLastCalledWith(VIDEO_CHUNK_BYTES, 3);
  expect(next.socket.write.mock.calls[1][0]).toEqual(Buffer.alloc(3));
  expect(next.socket.end).toHaveBeenCalledOnce();
  expect(onError).not.toHaveBeenCalled();
});

it('stops before the first read if the player has already closed during the header write', async () => {
  const { socket, request } = playerSocket();
  const onError = vi.fn();
  const source = vi.fn(read);
  socket.write.mockImplementationOnce(() => { throw new Error('Socket is closed.'); });
  request(source, onError);
  await setImmediate();
  expect(socket.destroy).toHaveBeenCalled();
  expect(source).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});

it('still reports failures reading the active range from the computer', async () => {
  const { request, socket } = playerSocket();
  const onError = vi.fn();
  const failure = new Error('Remote read failed');
  request(async () => { throw failure; }, onError);
  await setImmediate();
  expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
  expect(socket.destroy).toHaveBeenCalledOnce();
});

it('ignores a late read failure after a player timeout even before the native close event', async () => {
  const { request, socket } = playerSocket();
  const onError = vi.fn();
  request(async () => {
    const [, timeout] = socket.setTimeout.mock.calls[0];
    timeout();
    throw new Error('Late read failure');
  }, onError);
  await setImmediate();
  expect(socket.destroy).toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
