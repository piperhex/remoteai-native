const extendedPrefix = /^[/\\]{2}\?[/\\]/;
const drive = /^[a-z]:[/\\]/i;
const share = /^[/\\]{2}[^/\\?.][^/\\]*[/\\][^/\\]+/;

/** Only drive and UNC directories have an ordinary spelling. Device paths and verbatim-only names must survive. */
export function projectDisplayPath(path: string) {
  if (!extendedPrefix.test(path)) return path;
  const rest = path.slice(4);
  if (/(?:\.| )(?:[/\\]|$)/.test(rest)) return path;
  if (drive.test(rest)) return rest;
  if (/^UNC[/\\]/i.test(rest)) {
    const unc = '\\\\' + rest.slice(4);
    if (share.test(unc)) return unc;
  }
  return path;
}

/** Comparison only. Never use the folded value to open a folder or start a conversation. */
export function projectIdentity(path: string) {
  const display = projectDisplayPath(path);
  if (!drive.test(display) && !share.test(display)) return display;
  return display.replaceAll('\\', '/').replace(/([^/:])\/+$/, '$1').toLowerCase();
}

export function hasProjectPath(paths: readonly string[] | undefined, cwd: string) {
  if (!paths?.length || !cwd) return false;
  const key = projectIdentity(cwd);
  return paths.some(path => projectIdentity(path) === key);
}

export function groupByProject<T>(items: readonly T[], directory: (item: T) => string) {
  const groups = new Map<string, { cwd: string; data: T[] }>();
  for (const item of items) {
    const path = directory(item);
    const key = projectIdentity(path);
    const group = groups.get(key) ?? { cwd: projectDisplayPath(path), data: [] };
    group.data.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function distinctProjectPaths(paths: readonly string[]) {
  const unique = new Map<string, string>();
  for (const path of paths) {
    const key = projectIdentity(path);
    if (key && !unique.has(key)) unique.set(key, projectDisplayPath(path));
  }
  return [...unique.values()];
}
