import { copyTemplateLayout, templateImage } from './template';
import { attachTemplateRules } from './templateRules';

export const MAIL_FORMAT_COMMANDS = ['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'] as const;
export type MailFormatCommand = typeof MAIL_FORMAT_COMMANDS[number];
export const mailFormatLabels = {
  bold: 'client.mail.bold', italic: 'client.mail.italic', underline: 'client.mail.underline',
  insertUnorderedList: 'client.mail.bulletedList', insertOrderedList: 'client.mail.numberedList',
} as const;

const safeElements = new Set(('a b blockquote br caption code del div em h1 h2 h3 h4 h5 h6 hr i li ol p pre ' +
  's span strong sub sup table tbody td th thead tfoot tr u ul').split(' '));
const ignoredElements = new Set(('applet audio base button canvas embed form head iframe input link math noscript ' +
  'object script select style svg template textarea title video').split(' '));

export function allowedMailLink(href: string) {
  try {
    const url = new URL(href);
    if (['https:', 'http:', 'mailto:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Relative links have no trusted base in a received message. */ }
  return '';
}

function copyAttributes(source: Element, target: HTMLElement) {
  if (target.tagName === 'A') {
    const href = allowedMailLink(source.getAttribute('href') ?? '');
    if (href) {
      target.setAttribute('href', href);
      target.setAttribute('target', '_blank');
      target.setAttribute('rel', 'noopener noreferrer');
    }
  }
  if (target.tagName !== 'TD' && target.tagName !== 'TH') return;
  for (const key of ['colspan', 'rowspan']) {
    const n = Number(source.getAttribute(key));
    if (Number.isInteger(n) && n > 1 && n <= 100) target.setAttribute(key, String(n));
  }
}

function wrapTextStyles(target: HTMLElement, style: CSSStyleDeclaration) {
  const tags: string[] = [];
  if (style.fontWeight === 'bold' || Number(style.fontWeight) >= 600) tags.push('strong');
  if (style.fontStyle === 'italic') tags.push('em');
  if ((style.textDecorationLine || style.textDecoration).includes('underline')) tags.push('u');
  let inner = target;
  for (const tag of tags) {
    const child = document.createElement(tag);
    inner.appendChild(child);
    inner = child;
  }
  return inner;
}

function appendCleanNode(node: Node, parent: HTMLElement, depth: number, received: boolean) {
  if (node.nodeType === Node.TEXT_NODE) {
    parent.append(node.textContent ?? '');
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || depth > 128) return;
  const source = node as HTMLElement;
  const tag = source.localName.toLowerCase();
  if (source.namespaceURI !== 'http://www.w3.org/1999/xhtml' || ignoredElements.has(tag)) return;
  if (tag === 'img') {
    if (received) return templateImage(source, parent);
    const alt = source.getAttribute('alt');
    if (alt) parent.appendChild(document.createTextNode(alt));
    return;
  }
  let container = parent;
  if (safeElements.has(tag) || received && (tag === 'center' || tag === 'font')) {
    container = parent.ownerDocument.createElement(tag);
    copyAttributes(source, container);
    if (received) copyTemplateLayout(source, container);
    parent.appendChild(container);
    if (!received && tag === 'span') container = wrapTextStyles(container, source.style);
  }
  for (const child of Array.from(source.childNodes)) appendCleanNode(child, container, depth + 1, received);
}

// Template contents stay inert, including image fetches. Only freshly constructed, allowlisted nodes leave here.
export function sanitizeMailContent(value: string, received = false): HTMLDivElement {
  const input = document.createElement('template');
  input.innerHTML = value;
  const output = input.content.ownerDocument.createElement('div');
  for (const child of Array.from(input.content.childNodes)) appendCleanNode(child, output, 0, received);
  if (received) attachTemplateRules(input.content.firstElementChild, output);
  return output;
}

export function sanitizeMailHtml(value: string): string {
  return sanitizeMailContent(value).innerHTML;
}
