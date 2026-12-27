import { t } from '../../localization/browserClient';
import { ChatImageError, draftImage, MAX_CHAT_IMAGES, chatImageCharLimit,
  validateChatImages, type DraftImage } from '../attachments';

import { base64Bytes, getChatPolicy, MIB } from '../policy';
import { IMAGE_TYPES, withImageFileType } from '../../chat/draftImages';
import { compressChatImage, ImagePolicyError } from '../compressImage';
import { normalizeImageDataUrl } from '../imageDataUrl';
import type { ConnectionMode } from '../protocol';

function readOriginal(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new ChatImageError(t("client.chat.couldNotReadTheImagePleaseChooseItAgain")));
    reader.readAsDataURL(file);
  });
}

function checkSource(file: File, mode?: ConnectionMode) {
  if ((file.type && !file.type.startsWith('image/')) || !file.size) {
    throw new ChatImageError(t("client.chat.chooseAValidImage"));
  }
  const policy = getChatPolicy(mode);
  if (file.size > policy.imageSourceMaxMb * MIB) {
    throw new ChatImageError(t("client.chat.eachImageMustBeUnderMbChooseASmallerImage", { value1: policy.imageSourceMaxMb }));
  }
}

/** Only an explicit editor request may rasterize a source that cannot be opened inline. */
export async function readImageForAnnotation(file: File, mode?: ConnectionMode) {
  checkSource(file, mode);
  const url = normalizeImageDataUrl(await readOriginal(file));
  try { validateChatImages([url], mode); return url; }
  catch { /* Adapt an unsupported format or an oversized source for the editor. */ }
  const policy = getChatPolicy(mode);
  try {
    const image = new Image();
    // Desktop WebViews allow inline images but deliberately disallow blob: image sources.
    image.src = url;
    await image.decode();
    const compressed = await compressChatImage(async (edge, quality) => {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new ChatImageError(t("client.chat.thisBrowserCannotReadImagesTryAnotherBrowser"));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/jpeg', quality);
      return { value: url, bytes: base64Bytes(url) };
    }, policy, Math.floor((chatImageCharLimit(mode) - 'data:image/jpeg;base64,'.length) / 4) * 3, mode);
    return compressed;
  } catch (error) {
    if (error instanceof ChatImageError || error instanceof ImagePolicyError) throw new ChatImageError(error.message);
    throw new ChatImageError(t("client.chat.couldNotReadThisImageTryAJpgOrPng"));
  }
}

export async function pickChatImages(files: File[], remaining: number, mode?: ConnectionMode): Promise<DraftImage[]> {
  if (files.length > remaining) throw new ChatImageError(t("client.chat.youCanAddUpToImagesAtATime", { value1: MAX_CHAT_IMAGES }));
  const images: DraftImage[] = [];
  for (const source of files) {
    const file = withImageFileType(source);
    checkSource(file, mode);
    if (!IMAGE_TYPES.includes(file.type)) throw new ChatImageError(t("client.chat.couldNotReadThisImageTryAJpgOrPng"));
    images.push(draftImage(normalizeImageDataUrl(await readOriginal(file)), mode));
    validateChatImages(images.map((image) => image.url), mode);
  }
  return images;
}
