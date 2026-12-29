const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { webviewReactAliases } = require('./webview-react.cjs');
const { offlinePdfPlugin } = require('./offline-pdf.cjs');
const { gitDocumentStyle } = require('./git-document-style.cjs');
const root = path.resolve(__dirname, '..');

function licenseNotices(inputs) {
  const packages = new Set();
  for (const input of Object.keys(inputs)) {
    const match = input.match(/^(.*node_modules\/)((?:@[^/]+\/)?[^/]+)\//);
    if (match) packages.add(match[1] + match[2]);
  }
  // Sort esbuild's portable paths and read the actual filename even on case-sensitive filesystems.
  return [...packages].sort().map(relative => {
    const directory = path.resolve(root, relative);
    const entries = fs.readdirSync(directory).sort();
    const license = ['license', 'license.md', 'license.txt']
      .map(name => entries.find(file => file.toLowerCase() === name)).find(Boolean);
    if (!license) return '';
    const { name } = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    const notice = fs.readFileSync(path.join(directory, license), 'utf8').replace(/\r\n/g, '\n');
    return `${name}\n${notice.replace(/[ \t]+$/gm, '')}`;
  }).filter(Boolean).join('\n\n').replace(/--/g, '—');
}

async function build() {
  const { buildOfficeScript } = await import('../vendor/shared/scripts/build-office-script.mjs');
  const entry = path.resolve(__dirname, '../vendor/shared/file-preview/office/docxFrame.ts');
  const script = await buildOfficeScript(entry);
  const { code } = await esbuild.transform(script, {
    minify: true, legalComments: 'inline', supported: { 'template-literal': false },
  });
  writeAsset(path.join(root, 'assets/office-docx.txt'), code);
  await buildDocument('../vendor/shared/project-browser/nativeEntry.tsx', 'project-browser');
  await buildDocument('../vendor/shared/presentation/nativeEntry.tsx', 'presentation');
  await buildDocument('../vendor/shared/git/native/entry.tsx', 'git', {
    plugins: [await gitDocumentStyle(path.join(root, 'vendor/shared'))],
    loader: { '.png': 'dataurl' },
  });
  await buildDocument('../vendor/shared/webhooks/native/entry.tsx', 'webhooks', {
    plugins: [await gitDocumentStyle(path.join(root, 'vendor/shared'))],
  });
}

async function buildDocument(entry, name, options = {}) {
  const result = await esbuild.build({
    absWorkingDir: root, metafile: true,
    entryPoints: [path.resolve(__dirname, entry)],
    bundle: true, minify: true, format: 'iife', platform: 'browser', target: ['chrome100', 'safari16'],
    // Escape multiline snippets so generated source has no whitespace-only lines.
    supported: { 'template-literal': false },
    write: false, outfile: name + '.js', jsx: 'automatic', legalComments: 'inline',
    plugins: [offlinePdfPlugin(root)],
    // Native supplies the bundled workbook script over the host bridge, without a Vite asset URL.
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.BASE_URL': '""',
      'import.meta.env.WORKBOOK_EDITOR_ASSET': 'undefined' },
    alias: webviewReactAliases,
    ...options,
  });
  const script = result.outputFiles.find(file => file.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
  const css = result.outputFiles.find(file => file.path.endsWith('.css')).text;
  // A srcdoc editor inherits the host policy as well as the restrictions of its own sandbox.
  const media = name === 'presentation' || name === 'project-browser' ? 'media-src blob:; ' : '';
  const policy = name === 'webhooks'
    ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
    + "img-src data:; base-uri 'none'; form-action 'none'"
    : "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; "
    + "style-src 'unsafe-inline'; img-src data: blob:; " + media + 'frame-src about:';
  const html = `<!doctype html><!-- Bundled licenses:\n${licenseNotices(result.metafile.inputs)}\n-->
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy"
content="${policy}">
<style>html,body,#root{height:100%;margin:0;overflow:hidden}body{background:var(--panel,#fff)}
${css}</style></head><body><div id="root"></div><script>${script}</script></body></html>`;
  writeAsset(path.join(root, 'assets', name + '.html'), html);
}

function writeAsset(target, html) {
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== html) {
      throw new Error(path.basename(target) + ' is outdated. Run node scripts/build-project-browser.cjs');
    }
  } else fs.writeFileSync(target, html);
}
build().catch(error => { console.error(error); process.exitCode = 1; });
