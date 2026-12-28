import { GitIcon, type GitIconName } from './GitIcon';

const badges: Record<string, string> = {
  js: 'JS', mjs: 'JS', cjs: 'JS', jsx: 'JS', tsx: 'TS', ts: 'TS', mts: 'TS', cts: 'TS', rs: 'RS',
  css: '#', scss: '#', less: '#', py: 'PY', vue: 'V', go: 'GO', md: 'M↓', mdx: 'M↓',
};

function fileIcon(ext: string): GitIconName {
  if (/^(json|jsonc|json5)$/.test(ext)) return 'json';
  if (/^(png|svg|jpg|jpeg|webp|gif|avif)$/.test(ext)) return 'image';
  if (/^(html|xml|java|kt|sh|c|cpp|h|php|yml|yaml|toml)$/.test(ext)) return 'code';
  return 'text';
}

export function GitFileIcon({ path, folder, repository }: { path: string; folder?: boolean; repository?: boolean }) {
  if (repository) return <GitIcon name="branch" className="git-file-icon" />;
  if (folder) return <GitIcon name="folder" className="git-file-icon" />;
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const badge = Object.prototype.hasOwnProperty.call(badges, ext) ? badges[ext] : undefined;
  if (badge) return <span aria-hidden className="git-file-badge" data-type={badge}>{badge}</span>;
  const name = fileIcon(ext);
  return <GitIcon name={name} className={`git-file-icon git-file-icon-${name}`} />;
}
