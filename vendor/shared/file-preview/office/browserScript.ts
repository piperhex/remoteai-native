/// <reference path="./assets.d.ts" />
import word from './docxFrame.ts?office-script';
import slides from 'virtual:ppt/preview?office-script';
import presentation from 'virtual:ppt/editor?office-script';
import { hostedFrame } from '../hostedFrame';
import type { OfficeScriptFormat } from './format';
import { frameDocument } from './frameDocument';

const assets = { docx: word, pptx: slides, presentation };

export async function browserOfficeFrame(format: OfficeScriptFormat) {
  const url = new URL(assets[format], location.href);
  return hostedFrame(frameDocument({ url: url.href, format }));
}
