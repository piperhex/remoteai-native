import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { directoryProject } from '../projectDirectories';
import { callProject, type GitProjectResult, type GitProjectTask } from './project';
import { clearLogin, connection, createTask, defaultServer, hostOf, initialForm, projectParent, serverUrl,
  suggestedFolder, type GitForm, type GitProjectProps, type Source } from './projectForm';
import { useGitProjectJob } from './useGitProjectJob';
import { validRemoteUrl } from './sync';

type Options = GitProjectProps | (Pick<GitProjectProps, 'sync' | 'choose' | 'connected' | 'onBusyChange'> & {
  cwd: string; load?: never; projects?: never;
});

function useTarget({ cwd, projects, load }: Options) {
  const [base, setBase] = useState(() => projectParent(cwd || projects?.[0]?.cwd || ''));
  const [directory, setDirectory] = useState<string | undefined>(load ? undefined : cwd);
  const [browsing, browse] = useState(false);
  useEffect(() => {
    if (base || !load) return;
    let active = true;
    void load('').then(({ shortcuts }) => {
      if (active) setBase(shortcuts?.documents || shortcuts?.home || '');
    }).catch(() => { /* Manual paths and the folder picker are still available. */ });
    return () => { active = false; };
  }, [base, load]);
  return { base, directory, setDirectory, browsing, browse };
}

function useAccountCleanup(sync: GitProjectProps['sync'], session?: string) {
  const current = useRef(sync);
  current.current = sync;
  useEffect(() => {
    const client = current.current;
    return () => {
      // The host also expires sessions when a transport is lost before logout.
      if (session) void callProject(client, '', { action: 'startProject', task: { kind: 'logout', session } })
        .catch(() => undefined);
    };
  }, [session]);
}

export function useGitProject(props: Options) {
  const [form, set] = useState<GitForm>(() => props.load ? initialForm()
    : { ...initialForm(), mode: 'init', depth: '50' });
  const [search, setSearch] = useState('');
  const [verified, verify] = useState(false);
  const [created, setCreated] = useState<Extract<GitProjectResult, { kind: 'created' }>>();
  const target = useTarget(props);
  const clone = form.mode === 'clone';
  const url = form.url.trim();
  const suggested = clone ? suggestedFolder(target.base, url) : '';
  const path = target.directory ?? suggested;
  const input = connection(form);
  const task = createTask(form);
  const open = (cwd: string) => props.choose(directoryProject(cwd));
  const complete = (reply: GitProjectResult, action: GitProjectTask) => {
    if (reply.kind === 'verified') verify(true);
    if (reply.kind === 'created') {
      if (reply.saveFailed || reply.partial) setCreated(reply);
      else open(reply.cwd);
    }
    if (reply.kind !== 'repositories') return;
    const all = action.kind === 'more' ? [...form.account?.items ?? [], ...reply.items] : reply.items;
    const items = [...new Map(all.map(item => [item.url, item])).values()];
    set(previous => ({ ...previous, token: '', account: { ...reply, items } }));
  };
  const job = useGitProjectJob(props.sync, complete, props.connected);
  const { onBusyChange } = props;
  useLayoutEffect(() => { onBusyChange?.(job.busy); }, [onBusyChange, job.busy]);
  useAccountCleanup(props.sync, form.account?.session);
  useEffect(() => {
    if (job.error !== 'client.gitProject.authFailed' || form.account) return;
    set(previous => ({ ...previous, method: 'explicit', secret: '', token: '' }));
  }, [job.error, form.account]);
  const change = (patch: Partial<GitForm>) => {
    if (job.busy) return;
    job.clear();
    if ('url' in patch || 'method' in patch || 'username' in patch || 'secret' in patch || 'keyPath' in patch) {
      verify(false);
    }
    set(previous => ({ ...previous, ...patch }));
  };
  const source = (source: Source) => {
    if (source === form.source || job.busy) return;
    setSearch('');
    change({ ...clearLogin, url: '', source, server: source === 'url' ? '' : defaultServer[source],
      account: undefined, token: '' });
  };
  const login = (device = false) => {
    const server = serverUrl(form.server);
    if (form.source === 'url' || !server) return;
    if (device && form.source === 'github' && server === defaultServer.github) {
      job.start('', { kind: 'githubDevice' });
    } else if (form.token.trim()) {
      job.start('', { kind: 'login', provider: form.source, server, token: form.token.trim() });
    }
  };
  const changeUrl = (value: string) => {
    if (hostOf(value) !== hostOf(form.url)
      || value.trim().startsWith('https://') !== form.url.trim().startsWith('https://')) {
      change({ url: value, ...clearLogin, username: hostOf(value) === 'github.com' ? 'x-access-token' : '' });
    } else change({ url: value });
  };
  const ready = !!task && !!path.trim() && !job.busy && !created && !job.trust;
  const hosted = clone && form.source !== 'url';
  const needsLogin = hosted && !form.account;
  const canLogin = !!serverUrl(form.server) && !!form.token.trim() && !job.busy;
  const directory = (value: string) => { job.clear(); target.setDirectory(value); };
  const repositories = form.account?.items.filter(item =>
    item.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  return { form, change, job, login, clone, source, changeUrl, path, directory, created, ready, search, setSearch,
    repositories, verified, canTest: !!input && !job.busy, invalid: !!url && !validRemoteUrl(url),
    browse: target.browse, browsing: target.browsing, browseFrom: target.directory || target.base,
    hosted, needsLogin, canLogin,
    choose: (path: string) => { directory(path); target.browse(false); },
    submit: () => { if (ready && task) job.start(path.trim(), task); },
    test: () => {
      if (!input) return;
      verify(false);
      job.start(props.load ? '' : props.cwd, { kind: 'test', connection: input });
    },
    open: () => { if (created) open(created.cwd); },
    logout: () => { setSearch(''); change({ ...clearLogin, url: '', account: undefined }); },
    more: () => { if (form.account) job.start('', { kind: 'more', session: form.account.session }); },
  };
}
export type GitProjectModel = ReturnType<typeof useGitProject>;
