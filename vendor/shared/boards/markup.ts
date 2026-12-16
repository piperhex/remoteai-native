interface BrowserAsset { nonce: string; url: string; scrollbar: string }

// Native injects a bundled user script after this document loads. Only the sandboxed
// browser frame uses a script tag, restricted to the nonce on the packaged asset.
export function boardDocument(asset?: BrowserAsset) {
  const policy = asset ? `'nonce-${asset.nonce}'` : "'none'";
  const src = asset?.url.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  const script = asset ? `<script nonce="${asset.nonce}" src="${src}"></script>` : '';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none';
script-src ${policy}; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src data: blob:">
<style id="board-styles"></style><style>${asset?.scrollbar ?? ''}</style>
</head><body><div id="canvas"></div>${script}</body></html>`;
}
