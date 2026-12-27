/** Stable development URL. Production builds embed the content-hashed asset path. */
export const IMAGE_EDITOR_ASSET = 'image-editor.js';

export function imageEditorScriptUrl(baseURI: string) {
  const asset: string = import.meta.env.IMAGE_EDITOR_ASSET ?? IMAGE_EDITOR_ASSET;
  return new URL(`${import.meta.env.BASE_URL}${asset}`, baseURI).href;
}
