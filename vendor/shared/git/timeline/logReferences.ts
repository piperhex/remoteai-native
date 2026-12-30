import type { GitCommit, GitDecoration } from '../../remote-chat/gitTypes';

type Kind = GitDecoration['kind'];
interface Label { icons: Kind[]; name: string }
const order: Record<Kind, number> = { head: 0, local: 1, remote: 2, tag: 3 };

function legacyRef(raw: string, remotes: string[]): GitDecoration {
  if (raw === 'HEAD' || raw.startsWith('HEAD -> ')) {
    return { kind: 'head', name: raw.slice('HEAD -> '.length) || 'HEAD' };
  }
  if (raw.startsWith('tag: ')) return { kind: 'tag', name: raw.slice(5) };
  const remote = remotes.some(name => raw.startsWith(name + '/'));
  return { kind: remote ? 'remote' : 'local', name: raw };
}

function icons(ref: GitDecoration): Kind[] {
  return ref.kind === 'head' && ref.name !== 'HEAD' ? ['local', 'head'] : [ref.kind];
}

function compactName(branch: GitDecoration, refs: GitDecoration[], remotes: string[]) {
  if (branch.kind === 'remote' || branch.name === 'HEAD') return branch.name;
  const tracking = refs.find(ref => {
    if (ref.kind !== 'remote' || !ref.name.endsWith('/' + branch.name)) return false;
    const prefix = ref.name.slice(0, -branch.name.length - 1);
    return remotes.length ? remotes.includes(prefix) : !prefix.includes('/');
  });
  if (!tracking) return branch.name;
  return tracking.name.slice(0, -branch.name.length - 1) + ' & ' + branch.name;
}

/** Stack from back to front, keeping HEAD visible even for commits with many tags. */
function compact(refs: GitDecoration[], remotes: string[], tagNames: boolean): Label[] {
  const stack = refs.flatMap(icons);
  const layers = [...new Set(stack)].sort((left, right) => order[right] - order[left]);
  if (stack.filter(kind => kind === 'tag').length > 1) layers.unshift('tag');
  const first = refs.find(ref => ref.kind !== 'tag');
  const tag = tagNames && refs.find(ref => ref.kind === 'tag');
  const names = [first && compactName(first, refs, remotes), tag && tag.name].filter(Boolean);
  return [{ icons: layers, name: names.join(', ') }];
}

function expanded(refs: GitDecoration[], tagNames: boolean) {
  const labels = refs.filter(ref => ref.kind !== 'tag' || tagNames)
    .map(ref => ({ icons: icons(ref), name: ref.name }));
  const tags = refs.filter(ref => ref.kind === 'tag');
  if (!tagNames && tags.length) labels.push({ icons: tags.slice(0, 2).map(ref => ref.kind), name: '' });
  return labels;
}

export function logReferences(commit: GitCommit, remotes: string[], options: {
  compactRefs: boolean; tagNames: boolean;
}) {
  const raw = commit.decorations ?? commit.refs.map(value => legacyRef(value, remotes));
  const refs = raw.filter(ref => ref.kind !== 'remote' || !ref.name.endsWith('/HEAD'))
    .sort((left, right) => order[left.kind] - order[right.kind]);
  const labels = options.compactRefs ? compact(refs, remotes, options.tagNames) : expanded(refs, options.tagNames);
  return { refs, labels: refs.length ? labels : [] };
}
