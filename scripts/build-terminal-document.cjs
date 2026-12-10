const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const packageFile = (name, file) => path.join(path.dirname(require.resolve(`${name}/package.json`)), file);
const appearance = esbuild.buildSync({ entryPoints: [path.join(root, 'vendor/shared/terminal/theme.ts')],
  bundle: true, minify: true, format: 'iife', globalName: 'remoteTerminalAppearance',
  target: ['chrome100', 'safari16'], write: false }).outputFiles[0].text;
const paths = esbuild.buildSync({ entryPoints: [path.join(root, 'vendor/shared/terminal/pathLinks.ts')],
  bundle: true, minify: true, format: 'iife', globalName: 'remoteTerminalPaths',
  target: ['chrome100', 'safari16'], write: false }).outputFiles[0].text;
const grid = esbuild.buildSync({ entryPoints: [path.join(root, 'vendor/shared/terminal/grid.ts')],
  bundle: true, minify: true, format: 'iife', globalName: 'remoteTerminalGrid',
  target: ['chrome100', 'safari16'], write: false }).outputFiles[0].text;
const scripts = [appearance, paths, grid, read(packageFile('@xterm/xterm', 'lib/xterm.js')),
  read(packageFile('@xterm/addon-fit', 'lib/addon-fit.js')),
  read(path.join(root, 'vendor/shared/terminal/webviewTouch.js')), read(path.join(root, 'vendor/shared/terminal/webview.js'))];
const keys = [['Ctrl+C', '\x03'], ['Tab', '\t'], ['Esc', '\x1b'], ['↑', '\x1b[A'],
  ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C']];
const licenses = ['@xterm/xterm', '@xterm/addon-fit'].map(name => read(packageFile(name, 'LICENSE'))).join('\n');
const html = `<!doctype html><!-- Bundled xterm licenses:\n${licenses}\n-->
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';
  style-src 'unsafe-inline'">
<style>${read(packageFile('@xterm/xterm', 'css/xterm.css'))}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;
  background:var(--terminal-background,#fff);color:var(--terminal-foreground,#242424)}
body{display:flex;flex-direction:column}
#viewport{flex:1;min-height:0;min-width:0;padding:8px;overflow-x:auto;overflow-y:hidden;
  overscroll-behavior:none;touch-action:pan-x pinch-zoom}
#terminal{width:100%;height:100%}
#viewport::-webkit-scrollbar{height:4px}
#viewport::-webkit-scrollbar-thumb{background:var(--terminal-scrollbar,#b7c4bd);border-radius:2px}
.xterm{height:100%}.xterm-helper-textarea{font-size:16px}
.xterm .xterm-viewport{background:var(--terminal-background,#fff)}
nav{display:flex;gap:4px;padding:6px;flex-shrink:0;border-top:1px solid var(--terminal-border,#dfe5df)}
button{flex:1;min-width:0;min-height:44px;border:0;border-radius:8px;
  background:var(--terminal-key-background,#eef4f1);color:var(--terminal-key-foreground,#17211b)}
nav[hidden]{display:none}
@media(max-height:200px){#viewport{padding:4px 8px}nav{padding:4px 6px}button{min-height:32px}}
</style></head><body><main id="viewport" aria-label="终端"><div id="terminal"></div></main>
<nav aria-label="终端快捷键">
${keys.map(([label, key]) => `<button data-key='${JSON.stringify(key)}'>${label}</button>`).join('')}
</nav>${scripts.map(script => `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`).join('')}
</body></html>`;
const target = path.join(root, 'assets/terminal.html');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(target) || read(target) !== html) {
    throw new Error('Terminal asset is outdated. Run node scripts/build-terminal-document.cjs');
  }
} else {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
}
