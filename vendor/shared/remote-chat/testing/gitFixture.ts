import type { GitChanges, GitClient, GitCommit, GitCommitFile } from '../gitTypes';

const hash = (id: number) => ['f73a195b', 'ae102c38', 'c4397ed1', '72c48df0', 'e950cd31', '8f17d63a'][id - 1]
  .padEnd(40, String(id));
const commit = (id: number, parents: number[], subject: string, refs: string[] = []): GitCommit => ({
  hash: hash(id), parents: parents.map(hash), subject, refs, author: 'Alex', date: '2026-09-26T10:00:00+08:00',
  commitDate: '2026-09-26T11:30:00+08:00', isMine: id === 3,
});

/** Local UI fixtures never read or mutate a real repository. */
type SyncGitClient = { [Key in keyof Omit<GitClient, 'commitAndPush' | 'savedReview' | 'checks' | 'watch'
  | keyof import('../gitExtras/protocol').GitExtensions>]:
  (...args: Parameters<GitClient[Key]>) => Awaited<ReturnType<GitClient[Key]>> };

export function deletionFixtureFiles(): GitChanges['files'] {
  return [
    { path: 'docs/guide.md', originalPath: null, status: 'A ', unstageOnDelete: true, conflict: false, version: 'a' },
    { path: 'docs/manual.md', originalPath: null, status: 'M ', conflict: false, version: 'm' },
    { path: 'draft.md', originalPath: null, status: 'AM', conflict: false, version: 'am' },
    { path: 'config.js', originalPath: null, status: ' M', conflict: false, version: 'worktree' },
    { path: 'notes.txt', originalPath: null, status: '??', conflict: false, version: 'new' },
  ];
}

export function createGitFixture(initial?: GitChanges['files']): SyncGitClient {
  let settings = { autoMessage: false, revision: 0 };
  let branch: string | null = 'main';
  let head = hash(5);
  let files: GitChanges['files'] = initial ?? [
    { path: 'src/app.ts', originalPath: null, status: ' M', conflict: false, version: 'app-v1' },
    { path: 'README.md', originalPath: null, status: 'M ', conflict: false, version: 'readme-v1' },
    { path: '新文件 [1].txt', originalPath: null, status: '??', conflict: false, version: 'new-v1' },
    { path: 'src/chat/tools.ts', originalPath: null, status: ' M', conflict: false, version: 'tools-v1' },
    { path: 'src/chat/menu.ts', originalPath: null, status: ' M', conflict: false, version: 'menu-v1' },
    { path: 'src/theme.css', originalPath: null, status: 'MM', conflict: false, version: 'theme-v1' },
  ];
  let commits = [commit(5, [3, 4], '合并工具面板', ['HEAD -> main', 'tag: v1.2', 'tag: v1.1', 'origin/main']),
    commit(4, [2], '增加 Git 工具', ['feature/git']),
    commit(3, [2], '调整聊天界面'), commit(2, [1], '准备项目'), commit(1, [], '首次提交', ['tag: v1.0'])];
  const historyFiles = new Map<string, GitCommitFile[]>([[hash(5), [
    { path: 'src/app.ts', originalPath: null, status: 'M' },
    { path: 'src/chat/tools.ts', originalPath: null, status: 'A' },
    { path: 'src/chat/legacy.ts', originalPath: null, status: 'D' },
    { path: 'docs/工具说明.md', originalPath: 'docs/旧说明.md', status: 'R' },
  ]]]);
  return {
    conflict: (_cwd, path) => ({ path, version: 'conflict-v1', base: 'base\n', ours: 'left\n',
      theirs: 'right\n', result: '<<<<<<< HEAD\nleft\n=======\nright\n>>>>>>> incoming\n', markerSize: 7 }),
    resolveConflict: input => { files = files.map(file => file.path === input.path
      ? { ...file, conflict: false, status: 'M ', version: `${file.version}-resolved` } : file); },
    continueIntegration: () => undefined,
    settings: autoMessage => {
      if (autoMessage !== undefined) settings = { autoMessage, revision: settings.revision + 1 };
      return { ...settings };
    },
    generateMessage: input => ({ message: `feat: 更新 ${input.files.map(file => file.path).join('、')}` }),
    revision: input => {
      head = input.commit;
      if (input.action === 'checkout') branch = null;
      if (input.action === 'reset' && input.mode === 'hard') files = [];
    },
    repository: () => ({ upstream: `origin/${branch}`, ahead: 2, behind: 1, remotes: ['origin'], branches: [
      { name: 'main', ref: 'refs/heads/main', remote: false, occupied: false },
      { name: 'feature/git', ref: 'refs/heads/feature/git', remote: false, occupied: false },
      { name: 'release', ref: 'refs/heads/release', remote: false, occupied: true },
      { name: 'origin/develop', ref: 'refs/remotes/origin/develop', remote: true, occupied: false },
    ] }),
    action: input => {
      if (input.action === 'switch') branch = input.target!.replace(/^refs\/(heads|remotes\/origin)\//, '');
    },
    changes: cwd => ({ root: cwd, branch, head, files: [...files] }),
    history: (_cwd, skip) => ({ commits: commits.slice(skip, skip + 3), hasMore: skip + 3 < commits.length }),
    commitFiles: (_cwd, commit) => historyFiles.get(commit) ?? [],
    diff: (_cwd, path, commit) => ({ text: `diff --git a/${path || 'src/app.ts'} b/${path || 'src/app.ts'}\n`
      + '@@ -1 +1 @@\n-old code\n+new code\n' + (commit ? '+committed change\n' : ''), truncated: false }),
    commit: input => {
      if (input.message === 'fail') throw new Error('提交未完成，请在电脑上检查 Git 用户信息、提交检查和签名设置。');
      const selected = new Set(input.files.map(file => file.path));
      historyFiles.set(hash(6), files.filter(file => selected.has(file.path)).map(file => ({
        path: file.path, originalPath: file.originalPath, status: file.status === '??' ? 'A' : 'M' })));
      files = files.filter(file => !selected.has(file.path));
      commits = [commit(6, [5], input.message, ['HEAD -> main']),
        ...commits.map(entry => ({ ...entry, refs: entry.refs.filter(ref => ref !== 'HEAD -> main') }))];
      head = hash(6);
      return { hash: hash(6) };
    },
    fileAction: input => {
      const selected = new Set(input.files.map(file => file.path));
      files = files.flatMap(file => {
        if (!selected.has(file.path)) return [file];
        if (input.action === 'rollback' || file.status === '??') return [];
        if (input.action === 'deleteAndUnstageAdded' && file.unstageOnDelete) return [];
        return [{ ...file, unstageOnDelete: false, status: file.status[0] + 'D', version: `${file.version}-deleted` }];
      });
    },
  };
}

export function createAsyncGitFixture(
  initial?: GitChanges['files'],
): GitClient & Required<Pick<GitClient, 'savedReview'>> {
  const git = createGitFixture(initial);
  return { repository: async cwd => git.repository(cwd), action: async input => git.action(input),
    savedReview: async ({ file }) => file === undefined ? { files: [], next: null } : { text: '', next: null },
    conflict: async (cwd, path) => git.conflict(cwd, path),
    resolveConflict: async input => git.resolveConflict(input),
    continueIntegration: async (cwd, version) => git.continueIntegration(cwd, version),
    settings: async autoMessage => git.settings(autoMessage),
    generateMessage: async input => git.generateMessage(input),
    revision: async input => git.revision(input),
    changes: async cwd => git.changes(cwd), history: async (cwd, skip) => git.history(cwd, skip),
    commitFiles: async (cwd, commit) => git.commitFiles(cwd, commit),
    diff: async (cwd, path, commit) => git.diff(cwd, path, commit), commit: async input => git.commit(input),
    fileAction: async input => git.fileAction(input) };
}
