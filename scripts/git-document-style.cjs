const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const less = require('less');
const postcss = require('postcss');

/** Use the host application's typography transform and LESS scrollbar mixins in the offline document. */
exports.gitDocumentStyle = async shared => {
  const result = await esbuild.build({
    entryPoints: [path.join(shared, 'appearance/fontSizePlugin.ts')],
    bundle: true, write: false, platform: 'node', format: 'esm',
  });
  const { fontSizePlugin } = await import('data:text/javascript;base64,'
    + Buffer.from(result.outputFiles[0].contents).toString('base64'));
  const transform = postcss([fontSizePlugin()]);
  return {
    name: 'git-document-style',
    setup(build) {
      build.onLoad({ filter: /\.(?:less|css)$/ }, async args => {
        if (!args.path.startsWith(shared + path.sep)) return;
        const module = args.path.endsWith('.module.less');
        if (module && !args.suffix) {
          // Vite's default CSS-module export maps to esbuild's local-css namespace.
          const source = './' + path.basename(args.path) + '?styles';
          return { contents: 'import * as styles from ' + JSON.stringify(source) + '; export default styles;',
            resolveDir: path.dirname(args.path), loader: 'js' };
        }
        const text = await fs.promises.readFile(args.path, 'utf8');
        const css = args.path.endsWith('.less') ? (await less.render(text, { filename: args.path })).css : text;
        const compiled = await transform.process(css, { from: args.path, map: false });
        return { contents: compiled.css, loader: module ? 'local-css' : 'css' };
      });
    },
  };
};
