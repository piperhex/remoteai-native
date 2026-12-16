type Script = { url: string; source?: never } | { source: string; url?: never };

/** No host cookies, network providers, navigable forms, external fonts or workbook-supplied scripts. */
export function workbookDocument(nonce: string, script: Script) {
  const src = script.url ? `src="${script.url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"` : '';
  const source = script.source?.replace(/<\/script/gi, '<\\/script') ?? '';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none';
script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:">
</head><body><div id="editor"></div><script nonce="${nonce}" ${src}>${source}</script></body></html>`;
}
