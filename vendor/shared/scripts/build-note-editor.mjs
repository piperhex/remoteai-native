import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const locales = ['zh_CN', 'en_US', 'ru_RU', 'ja_JP'];

// Assemble classic scripts for both the opaque browser iframe and the offline native WebView.
// Vditor identifies its optional dependencies by their script IDs, even when already bundled.
export function buildNoteEditor(root) {
  const require = createRequire(resolve(root, 'package.json'));
  const dist = dirname(require.resolve('vditor'));
  const read = file => readFileSync(resolve(dist, file), 'utf8').replaceAll('\r\n', '\n');
  const shared = file => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
  const math = read('js/katex/katex.min.css').replace(/src:url\((fonts\/[^()]+\.woff2)\)[^}]+/g, (_, path) => {
    const data = readFileSync(resolve(dist, 'js/katex', path)).toString('base64');
    return `src:url(data:font/woff2;base64,${data}) format("woff2")`;
  });
  const highlight = read('js/highlight.js/styles/github.min.css');
  const dark = read('js/highlight.js/styles/github-dark.min.css');
  const styles = [read('index.css'), math, highlight, shared('../notes/editor.css'),
    shared('../notes/tablePopup.css'), shared('../notes/tableToolbar.css')].join('\n');
  const languages = locales.map(locale => read('js/i18n/' + locale + '.js') +
    `\n;window.noteLocales["${locale}"] = window.VditorI18n;`).join('\n');
  const scripts = ['js/lute/lute.min.js', 'index.min.js', 'js/icons/ant.js', 'js/highlight.js/highlight.min.js',
    'js/highlight.js/third-languages.js', 'js/katex/katex.min.js', 'js/katex/mhchem.min.js', 'js/mermaid/mermaid.min.js'];
  return [
    ...scripts.map(read),
    'window.noteLocales = {}', languages,
    `document.getElementById("note-styles").textContent = ${JSON.stringify(styles)}`,
    `document.getElementById("note-dark").textContent = ${JSON.stringify(dark)}`,
    shared('../notes/editorShortcuts.js'), shared('../notes/editorFormatting.js'),
    shared('../notes/editorIndent.js'), shared('../notes/editorLinks.js'),
    shared('../notes/tableMarkdown.js'), shared('../notes/editorTables.js'),
    shared('../notes/tablePopup.js'), shared('../notes/tableToolbar.js'), shared('../notes/editor.js'),
  ].join('\n;\n');
}
