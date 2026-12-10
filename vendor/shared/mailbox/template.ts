const properties = new Set(('background-color background-repeat background-position background-size ' +
  'color width max-width height border-collapse border-spacing ' +
  'border-radius text-align text-decoration text-transform vertical-align font-size font-family font-style font-weight ' +
  'line-height letter-spacing display table-layout').split(' '));
const spacing = /^(?:margin|padding)(?:-(?:top|right|bottom|left))?$/;
const border = /^border(?:-(?:top|right|bottom|left))?(?:-(?:width|color|style))?$/;
const literal = /^[a-z\d#.,% '"\p{Script=Han}-]{1,160}$/iu;
const rgb = /^rgba?\([\d.,% ]{1,60}\)$/i;
const raster = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/]+=*$/i;

function imageSource(raw: string) {
  if (raster.test(raw)) return raw;
  try {
    const url = new URL(raw.startsWith('//') ? 'https:' + raw : raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !host.includes('.') ||
        /(?:\.localhost|\.local)$/.test(host) || /^(?:127|10|0|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host)) return '';
    url.protocol = 'https:';
    return url.href;
  } catch { return ''; }
}

function backgroundImage(raw: string) {
  const match = /^url\(\s*["']?([^<>"'()\\\s]+)["']?\s*\)$/i.exec(raw);
  const src = match && imageSource(match[1]);
  return src ? 'url("' + src + '")' : '';
}

export function copyVisualStyle(style: CSSStyleDeclaration, target: CSSStyleDeclaration) {
  for (const key of Array.from(style)) {
    const priority = style.getPropertyPriority(key);
    const value = style.getPropertyValue(key);
    if (key === 'background') {
      for (const part of ['background-color', 'background-image', 'background-position', 'background-repeat',
        'background-size']) copyValue(part, style.getPropertyValue(part), priority, target);
    } else copyValue(key, value, priority, target);
  }
}

function copyValue(key: string, value: string, priority: string, target: CSSStyleDeclaration) {
  if (key === 'background-image') {
    const image = backgroundImage(value);
    if (image) target.setProperty(key, image, priority);
  } else if ((properties.has(key) || spacing.test(key) || border.test(key)) && (literal.test(value) || rgb.test(value))) {
    target.setProperty(key, value, priority);
  }
}

export function templateImage(source: Element, parent: HTMLElement) {
  const alt = source.getAttribute('alt') ?? '';
  const style = (source as HTMLElement).style;
  if (style.display === 'none' || [style.width, style.height].some(value => /^(?:0|1)(?:px)?$/.test(value))) return;
  const src = imageSource(source.getAttribute('src')?.trim() ?? '');
  const pixel = ['width', 'height'].some(key => /^[01]$/.test(source.getAttribute(key)?.trim() ?? ''));
  if (!src || pixel) {
    parent.append(alt);
    return;
  }
  const image = parent.ownerDocument.createElement('img');
  image.alt = alt;
  image.setAttribute('referrerpolicy', 'no-referrer');
  image.decoding = 'async';
  copyTemplateLayout(source, image);
  image.src = src;
  parent.append(image);
}

export function copyTemplateLayout(source: Element, target: HTMLElement) {
  for (const { name, value } of Array.from(source.attributes)) {
    if (/^(width|height|cellpadding|cellspacing|border|size)$/.test(name) && /^\d{1,4}(\.\d{1,2})?%?$/.test(value) ||
        /^(align|valign|bgcolor|color|face)$/.test(name) && literal.test(value) ||
        name === 'role' && target.tagName === 'TABLE' && value === 'presentation') target.setAttribute(name, value);
  }
  const background = target.getAttribute('bgcolor');
  if (background) target.style.backgroundColor = background;
  const legacy = source.getAttribute('background');
  if (legacy) target.style.backgroundImage = backgroundImage('url("' + legacy + '")');
  const classes = source.getAttribute('data-mail-class');
  if (classes && /^[\w -]{1,256}$/.test(classes)) target.setAttribute('data-mail-class', classes);
  copyVisualStyle((source as HTMLElement).style, target.style);
  const maxWidth = target.style.maxWidth;
  if (/^\d+(?:\.\d+)?(?:px|em|rem)$/i.test(maxWidth)) target.style.maxWidth = `min(100%, ${maxWidth})`;
  if (target.tagName === 'TABLE') {
    const width = target.style.width || target.getAttribute('width') || '';
    if (/^\d+(?:\.\d+)?(?:px)?$/.test(width)) {
      // A fixed nested table otherwise sets the outer table's intrinsic minimum to its desktop width.
      const limit = width.endsWith('px') ? width : width + 'px';
      target.style.width = '100%';
      target.style.maxWidth = `min(${target.style.maxWidth || '100%'}, ${limit})`;
      target.style.tableLayout = 'fixed';
    }
  }
  if (target.tagName === 'TD' || target.tagName === 'TH') fitCell(source, target);
}

function pixelWidth(element: Element | null) {
  const width = (element as HTMLElement | null)?.style.width || element?.getAttribute('width') || '';
  return /^\d+(?:\.\d+)?(?:px)?$/.test(width) ? parseFloat(width) : 0;
}

function fitCell(source: Element, target: HTMLElement) {
  const tableWidth = pixelWidth(source.closest('table'));
  const cellWidth = pixelWidth(source);
  if (tableWidth && cellWidth) target.style.width = Math.min(100, 100 * cellWidth / tableWidth) + '%';
}
