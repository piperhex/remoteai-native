import { beforeEach, expect, it, vi } from 'vitest';
import { canShareToGroup, prepareAgentFiles, prepareLoungeFiles, type IncomingFile } from './files';

const mocks = vi.hoisted(() => ({ read: vi.fn(), agentPhoto: vi.fn(), loungePhoto: vi.fn() }));
vi.mock('react-native', () => ({ Image: { getSize: async () => ({ width: 12, height: 24 }) } }));
vi.mock('expo-file-system', () => ({ EncodingType: { Base64: 'base64' }, readAsStringAsync: mocks.read }));
vi.mock('../lounge/images', () => ({ prepareNativeImage: mocks.loungePhoto }));
vi.mock('../chat/chatPhotos', () => ({ preparePhoto: mocks.agentPhoto, validatePhotos: vi.fn() }));

const photo: IncomingFile = { name: '旅行.png', uri: 'file:///inbox/a/0', size: 4, mime: 'image/png' };
const file: IncomingFile = { ...photo, name: '旅行.pdf', uri: 'file:///inbox/a/1', mime: 'application/pdf' };
beforeEach(() => { vi.resetAllMocks(); });

it('offers group chat only for nonempty, image-only selections and enforces this again at send', async () => {
  expect(canShareToGroup([])).toBe(false);
  expect(canShareToGroup([photo, photo])).toBe(true);
  expect(canShareToGroup([photo, file])).toBe(false);
  await expect(prepareLoungeFiles([photo, file])).rejects.toThrow('client.lounge.attachmentLimit');
  expect(mocks.loungePhoto).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
});

it('keeps the selected peer and reads private file bytes on demand even when images are in the same share', async () => {
  mocks.loungePhoto.mockResolvedValue('data:image/png;base64,YQ==');
  const draft = await prepareLoungeFiles([photo, file], 'lin');
  expect(draft.to).toBe('lin');
  expect(draft.images).toEqual(['data:image/png;base64,YQ==']);
  expect(draft.files?.[0]).toMatchObject({ name: file.name, size: file.size, mime: file.mime });
  expect(mocks.read).not.toHaveBeenCalled();
  await draft.files?.[0].read(1, 2);
  expect(mocks.read).toHaveBeenCalledWith(file.uri, { encoding: 'base64', position: 1, length: 2 });
});

it('makes an Agent Hub batch independent of the source URI and preserves document names', async () => {
  const dataUrl = 'data:image/jpeg;base64,YQ==';
  mocks.agentPhoto.mockResolvedValue({ id: 'preview', uri: photo.uri, dataUrl });
  mocks.read.mockResolvedValue('YQ==');
  const draft = await prepareAgentFiles([file, photo], 'relay');
  expect(draft.attachments).toEqual([{ kind: 'file', path: '', name: file.name, data: 'YQ==' }]);
  expect(draft.photos).toEqual([{ id: 'preview', name: photo.name, uri: dataUrl, dataUrl }]);
});

it('keeps an oversized selection out of the lounge message before reading any files', async () => {
  await expect(prepareLoungeFiles([file, file, file, file], 'lin')).rejects.toThrow('client.lounge.attachmentLimit');
  expect(mocks.read).not.toHaveBeenCalled();
});
