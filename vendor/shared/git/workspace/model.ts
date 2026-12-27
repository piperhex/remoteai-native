import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageKey, TranslationValues } from '../../localization/messages';
import { t } from '../../localization/browserClient';
import type { GitChange, GitChanges, GitRepositoryEntry } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { WorkspaceRequest, WorkspaceResponse } from '../../remote-chat/gitExtras/workspace';

type ShortKey<TKey> = TKey extends `client.gitExtras.${infer Name}` ? Name : never;
export type Label = ShortKey<MessageKey>;
export const label = (key: Label, values?: TranslationValues) => t(`client.gitExtras.${key}`, values);
export type Page = 'saves' | 'trees' | 'groups' | 'patches' | 'ignore' | 'prs' | 'activity';
export type Query = <K extends WorkspaceResponse['kind']>(
  input: WorkspaceRequest, kind: K,
) => Promise<Extract<WorkspaceResponse, { kind: K }>>;
export interface SectionProps {
  selection: import('../../remote-chat/gitExtras/staging').CommitSelection;
  syncClient: import('../../remote-chat/gitTypes').GitClient['sync'];
  repo: GitRepositoryEntry; changes: GitChanges; files: GitChange[]; selected: GitChange[];
  disabled: boolean; read: Query; write: (request: WorkspaceRequest) => Promise<boolean>;
  select: (files: GitChange[]) => void; switchTree: (root: string) => void;
}

export function useWorkspaceRequests(panel: RemoteGit, root: string, connected: boolean) {
  const [error, setError] = useState<unknown>();
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const live = useRef(true);
  const requestId = useRef(0);
  const inFlight = useRef(false);
  const service = panel.client.workspace;
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; requestId.current++; };
  }, [root, connected, service]);
  const read: Query = useCallback(async <K extends WorkspaceResponse['kind']>(request: WorkspaceRequest, kind: K) => {
    if (!service || !connected) throw new Error('client.gitExtras.unsupported');
    const result = await service(root, request);
    if (result.kind !== kind) throw new Error('client.gitExtras.unsupported');
    return result as Extract<WorkspaceResponse, { kind: K }>;
  }, [service, root, connected]);
  const write = async (request: WorkspaceRequest) => {
    if (!service || !connected || panel.busy || inFlight.current || !live.current) return false;
    const id = ++requestId.current;
    inFlight.current = true;
    setLoading(true); setError(undefined); setDone(false);
    let ok = false;
    try {
      await panel.runGitTask(async () => {
        if (!live.current || id !== requestId.current) return;
        try {
          const result = await service(root, request);
          if (result.kind !== (request.action === 'setGroups' ? 'groups' : 'done')) {
            throw new Error('client.gitExtras.unsupported');
          }
          ok = true;
        } catch (cause) {
          if (live.current && id === requestId.current) setError(cause);
          throw cause;
        }
      }, 'client.gitExtras.completed');
    } finally {
      inFlight.current = false;
      if (live.current) { setLoading(false); setDone(ok && id === requestId.current); }
    }
    return ok && live.current && id === requestId.current;
  };
  return { read, write, loading, error, done };
}

/** Bind asynchronous results to a particular repository, selection and preview. */
export function useQuery<K extends WorkspaceResponse['kind']>(
  read: Query, input: WorkspaceRequest | undefined, kind: K,
) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    key: string; data?: Extract<WorkspaceResponse, { kind: K }>; error?: unknown;
  }>();
  const key = input ? JSON.stringify(input) : '';
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    let valid = true;
    const request = latest.current;
    if (!request) { setState(undefined); return; }
    setState(undefined);
    read(request, kind).then(data => { if (valid) setState({ key, data }); })
      .catch(error => { if (valid) setState({ key, error }); });
    return () => { valid = false; };
  }, [read, key, kind, revision]);
  const result = state?.key === key ? state : undefined;
  return { data: result?.data, error: result?.error, loading: !!key && !result,
    refresh: () => setRevision(value => value + 1) };
}

export const selectedFiles = (files: GitChange[]) => files.map(({ path, version }) => ({ path, version }));
