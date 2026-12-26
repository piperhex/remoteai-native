const frameAsset = /^(?:mind-map\/runtime|office\/office-(?:docx|pptx|presentation))-[\w-]+\.js$/;
const workbookAsset = /^workbooks\/editor-[0-9a-f]{16}\.js$/;

/** A sandboxed WebKit frame must also satisfy the parent page's per-response script policy. */
export function hostedFrameNonce(src: string) {
  const prefix = location.origin + '/assets/';
  if (!src.startsWith(prefix)) return;
  const asset = src.slice(prefix.length);
  if (!frameAsset.test(asset) && !workbookAsset.test(asset)) return;
  const nonce = document.head.querySelector<HTMLMetaElement>('meta[name="remoteai-frame-script"]')?.nonce;
  if (nonce && /^[\w-]{22}$/.test(nonce)) return nonce;
}

/** Only use with the application templates, never with the contents of an HTML preview. */
export function hostedFrame(html: string): string {
  return html.replace(/<script src="([^"]+)">/, (tag, src: string) => {
    const nonce = hostedFrameNonce(src);
    return nonce ? '<script nonce="' + nonce + '" src="' + src + '">' : tag;
  });
}
