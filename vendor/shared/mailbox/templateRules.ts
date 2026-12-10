import { copyVisualStyle } from './template';

let nextSheet = 0;
const maxRules = 256;

// Rebuild class-only selectors inside this message. Container queries use the reading pane's width.
export function attachTemplateRules(source: Element | null, output: HTMLElement) {
  const encoded = source?.getAttribute('data-mail-rules');
  if (!encoded || encoded.length > 65536) return;
  let rules: unknown;
  try { rules = JSON.parse(encoded); } catch { return; }
  if (!Array.isArray(rules) || rules.length > maxRules) return;
  const root = output.firstElementChild;
  if (!root || root.tagName !== 'DIV') return;
  const scope = String(++nextSheet);
  const document = output.ownerDocument;
  const input = document.createElement('span').style;
  const clean = document.createElement('span').style;
  const sheet = document.createElement('style');
  for (const rule of rules) {
    if (!rule || typeof rule.class !== 'string' || !/^[a-zA-Z_][\w-]{0,63}$/.test(rule.class) ||
        typeof rule.style !== 'string') continue;
    const width = rule.maxWidth ?? 0;
    if (!Number.isInteger(width) || width < 0 || width > 9999) continue;
    input.cssText = rule.style;
    clean.cssText = '';
    copyVisualStyle(input, clean);
    if (!clean.length || /[<>]/.test(clean.cssText)) continue;
    const selector = '[data-mail-sheet="' + scope + '"] [data-mail-class~="' + rule.class + '"]';
    const text = selector + '{' + clean.cssText + '}';
    sheet.append(width ? '@container mail-reader (max-width:' + width + 'px){' + text + '}' : text);
  }
  if (sheet.textContent) {
    root.setAttribute('data-mail-sheet', scope);
    root.prepend(sheet);
  }
}
