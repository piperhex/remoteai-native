import * as Files from 'expo-file-system';
import { Image } from 'react-native';
import type { LoungeDraft } from '../../vendor/shared/lounge/types';
import { attachmentByteLimit, checkAttachmentSize, MAX_ATTACHMENTS } from '../../vendor/shared/lounge/attachments';
import { type AttachmentReference } from '../../vendor/shared/conversation/attachmentTypes';
import { remoteAttachments } from '../../vendor/shared/remote-chat/composerAttachments';
import { checkFileUploadSize } from '../../vendor/shared/remote-chat/policy';
import type { ConnectionMode } from '../../vendor/shared/remote-chat/protocol';
import { prepareNativeImage } from '../lounge/images';
import { preparePhoto, validatePhotos, type ChatPhoto } from '../chat/chatPhotos';

export interface IncomingFile { name: string; uri: string; size: number; mime: string }
export interface IncomingBatch { id: string; files: IncomingFile[] }
export const isPhoto = (file: IncomingFile) => /^image\/(png|jpeg|gif|webp|heic|heif|avif)$/i.test(file.mime);
export const canShareToGroup = (files: IncomingFile[]) => files.length > 0 && files.every(isPhoto);

async function photoAsset(file: IncomingFile) {
  const dimensions = await Image.getSize(file.uri);
  return { uri: file.uri, fileName: file.name, fileSize: file.size, mimeType: file.mime, ...dimensions };
}

export async function prepareAgentFiles(files: IncomingFile[], mode: ConnectionMode) {
  const photos: (ChatPhoto & { name: string })[] = [], attachments: AttachmentReference[] = [];
  for (const file of files) {
    if (isPhoto(file)) {
      const photo = await preparePhoto(await photoAsset(file), mode);
      photos.push({ ...photo, name: file.name, uri: photo.dataUrl });
      validatePhotos(photos, mode);
    } else {
      checkFileUploadSize(file.size, mode);
      const data = await Files.readAsStringAsync(file.uri, { encoding: Files.EncodingType.Base64 });
      attachments.push({ kind: 'file', path: '', name: file.name, data });
      remoteAttachments(attachments, mode);
    }
  }
  return { photos, attachments };
}

export async function prepareLoungeFiles(batch: IncomingFile[], to?: string): Promise<LoungeDraft> {
  if (!batch.length || batch.length > MAX_ATTACHMENTS || (!to && !canShareToGroup(batch))) {
    throw new Error('client.lounge.attachmentLimit');
  }
  const draft: LoungeDraft = { text: '', images: [], files: [], to };
  for (const file of batch) {
    if (isPhoto(file)) {
      const asset = await photoAsset(file);
      // ImagePicker normally preconverts HEIC. Let the same encoder convert external images.
      const mimeType = /^image\/(heic|heif|avif)$/i.test(file.mime) ? undefined : file.mime;
      draft.images.push(await prepareNativeImage({ ...asset, mimeType }, false, attachmentByteLimit('image', !!to)));
    } else {
      checkAttachmentSize(file, 'file', to);
      draft.files!.push({ ...file, read: (position, length) =>
        Files.readAsStringAsync(file.uri, { encoding: Files.EncodingType.Base64, position, length }) });
    }
  }
  return draft;
}
