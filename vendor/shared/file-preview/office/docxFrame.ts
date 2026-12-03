import { renderAsync } from 'docx-preview';
import { receiveOfficeFile } from './frame';
import { checkWordArchive } from './wordArchive';

receiveOfficeFile(async (bytes, paper) => {
  checkWordArchive(bytes);
  await renderAsync(bytes, paper, undefined, {
    inWrapper: false, ignoreFonts: true, useBase64URL: true, renderAltChunks: false,
  });
  const pages = Array.from(paper.querySelectorAll<HTMLElement>('section.docx'));
  if (!pages.length) throw new Error('Empty document');
  const width = Math.max(...pages.map(page => page.offsetWidth));
  paper.style.width = `${width}px`;
  return { width, count: 1, show: async () => {} };
});
