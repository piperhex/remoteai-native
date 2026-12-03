import path from 'node:path';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

async function licenseNotice(directory, file) {
  const content = await fs.readFile(path.join(directory, file), 'utf8');
  return `/*! ${path.basename(directory)} / ${file}\n${content.replaceAll('*/', '* /').trim()}\n*/`;
}

async function rendererLicenses(entry) {
  const resolve = createRequire(entry).resolve;
  const slides = entry.endsWith('pptxFrame.ts');
  const dist = path.dirname(resolve(slides ? '@aiden0z/pptx-renderer/browser' : 'docx-preview'));
  const root = path.dirname(dist);
  const zip = path.dirname(resolve('jszip/package.json'));
  const notices = [licenseNotice(root, 'LICENSE'), licenseNotice(zip, 'LICENSE.markdown')];
  if (slides) {
    for (const file of ['THIRD_PARTY_NOTICES.md', 'licenses/ECMA-text-copyright-notice.txt',
      'licenses/mtx-decompressor-MPL-2.0.txt']) notices.push(licenseNotice(root, file));
    const charts = path.dirname(resolve('echarts/package.json'));
    notices.push(licenseNotice(charts, 'NOTICE'), licenseNotice(charts, 'LICENSE'),
      licenseNotice(path.dirname(resolve('zrender/package.json')), 'LICENSE'));
  }
  return (await Promise.all(notices)).join('\n');
}

export async function buildOfficeScript(entry) {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, format: 'iife',
    minify: true, legalComments: 'inline', target: ['chrome100', 'safari16'],
    nodePaths: [path.resolve('node_modules')], define: { 'process.env.NODE_ENV': '"production"' },
  });
  return `${result.outputFiles[0].text}\n${await rendererLicenses(entry)}\n`.replaceAll('\r\n', '\n');
}
