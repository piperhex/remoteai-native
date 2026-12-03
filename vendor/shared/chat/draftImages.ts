export const MAX_IMAGES = 8;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export interface DraftImage { id: string; name: string; url?: string }

/** File copies can omit the MIME type even when the image extension is available. */
export function withImageFileType(file: File): File {
  if (file.type && file.type !== 'application/octet-stream') return file;
  const extension = /\.(png|jpe?g|webp|gif)$/i.exec(file.name)?.[1].toLowerCase();
  if (!extension) return file;
  return new File([file], file.name, {
    type: `image/${extension === 'jpg' ? 'jpeg' : extension}`, lastModified: file.lastModified,
  });
}

export function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result) : reject(new Error("Invalid image"));
    reader.onerror = reader.onabort = () => reject(new Error("Image read failed"));
    reader.readAsDataURL(file);
  });
}
