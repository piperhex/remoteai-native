import type { OfficeScriptFormat } from './format';

interface OfficeScript { url?: string; inline?: string; nonce?: string; format?: OfficeScriptFormat }

// Only application-built code enters this template. Document bytes travel over a private MessagePort.
export function frameDocument(script: OfficeScript) {
  const source = script.url || `'nonce-${script.nonce}'`;
  const policy = `default-src 'none'; script-src ${source}; style-src 'unsafe-inline'; img-src data: blob:; `
    + (script.format === 'presentation' ? 'media-src blob:; ' : '')
    + "frame-src 'none'; object-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";
  const tag = script.url ? `<script src="${script.url}"></script>`
    : `<script nonce="${script.nonce}">${script.inline!.replace(/<\/script/gi, '<\\/script')}</script>`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>*{box-sizing:border-box}html,body{margin:0;background:#eff1f2}
    #surface{position:relative;overflow:hidden;margin:auto}
    #paper{position:absolute;top:0;left:0;transform-origin:top left;background:white;color:#222}
    section.docx{background:white;margin:0 auto 8px}#paper a{pointer-events:none}</style>
    <div id="surface"><div id="paper"></div></div>${tag}`;
}
