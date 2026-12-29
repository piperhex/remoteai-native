import { useEffect, useRef, useState } from 'react';
import { getGuiToolWatch } from '../toolUpdates';
import { callProject, CANCELLED, projectReply, UPDATE_HOST, type GitProgress, type GitProjectResult, type GitProjectTask } from './project';
import { GIT_WORKFLOW } from './protocol';
import type { SyncClient, SyncResponse } from './sync';

interface Pending { id?: string; cancel: boolean; sendCancel?: () => void; stop?: () => void }
type Running = { action: GitProjectTask['kind']; progress: GitProgress; cancelling?: boolean };
type Request = { task: GitProjectTask; cwd: string };
type Handler = (reply: GitProjectResult, task: GitProjectTask) => void;

/** The host owns the worker. Reconnect its status subscription without repeating a checkout. */
export function useGitProjectJob(sync: SyncClient | undefined, onResult: Handler) {
  const [running, setRunning] = useState<Running>();
  const [error, setError] = useState('');
  const [trust, setTrust] = useState<{ fingerprint: string; request: Request }>();
  const active = useRef<Pending>();
  const latest = useRef(onResult);
  latest.current = onResult;
  const clear = () => { setError(''); setTrust(undefined); };
  useEffect(() => {
    setRunning(undefined);
    setTrust(undefined);
    setError('');
    return () => {
      const job = active.current;
      active.current = undefined;
      job?.stop?.();
      if (job && !job.cancel) { job.cancel = true; job.sendCancel?.(); }
    };
  }, [sync]);
  const start = async ({ cwd, task }: Request) => {
    if (active.current) return;
    const job: Pending = { cancel: false };
    active.current = job;
    clear();
    setRunning({ action: task.kind, progress: { kind: 'running', phase: 'starting' } });
    const finish = () => {
      active.current = undefined;
      job.stop?.();
      setRunning(undefined);
    };
    const fail = (reason: unknown) => {
      if (active.current !== job) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      const safe = /^client\.(gitProject|gitSync|gitExtras|git|errors|errorsCodexGui)\.\w+$/.test(message);
      setError(safe ? message : job.id ? 'client.gitProject.interrupted' : UPDATE_HOST);
      finish();
    };
    const receive = (reply: ReturnType<typeof projectReply>) => {
      if (active.current !== job) return;
      if (reply.kind === 'started') { fail(UPDATE_HOST); return; }
      if (reply.kind === 'running') {
        setRunning({ action: task.kind, progress: reply, cancelling: job.cancel });
        return;
      }
      if (reply.kind === 'trust') setTrust({ fingerprint: reply.fingerprint, request: { task, cwd } });
      else latest.current(reply, task);
      finish();
    };
    try {
      const first = await callProject(sync, cwd, { action: 'startProject', task });
      if (!sync || first.kind !== 'started') throw new Error(UPDATE_HOST);
      job.id = first.job;
      job.sendCancel = () => {
        void callProject(sync, cwd, { action: 'cancelProject', job: first.job }).then(reply => {
          // The acknowledgement may be older than the most recent progress event.
          if (reply.kind !== 'running') receive(reply);
        }).catch(fail);
      };
      if (job.cancel) job.sendCancel();
      if (active.current !== job) return;
      const request = { action: 'projectStatus', job: first.job } as const;
      const watch = getGuiToolWatch(sync);
      let fallback = false;
      const unavailable = () => {
        if (active.current !== job || fallback) return;
        fallback = true;
        job.stop?.();
        job.stop = undefined;
        // An older host may have already completed. Never retry a running task or its start.
        void callProject(sync, cwd, request).then(reply => {
          if (reply.kind === 'running') fail('client.gitProject.interrupted');
          else receive(reply);
        }).catch(fail);
      };
      if (!watch) { unavailable(); return; }
      const stop = watch<SyncResponse>({ operation: GIT_WORKFLOW, tool: 'sync', cwd, request }, data => {
        if (fallback || active.current !== job) return;
        try { receive(projectReply(data)); } catch (reason) { fail(reason); }
      }, unavailable);
      if (fallback || active.current !== job) stop();
      else job.stop = stop;
    } catch (reason) { fail(reason); }
  };
  const cancel = () => {
    const operation = active.current;
    if (!operation || operation.cancel) return;
    operation.cancel = true;
    operation.sendCancel?.();
    setRunning(value => value && { ...value, cancelling: true });
  };
  const confirm = () => {
    if (!trust) return;
    const { cwd, task } = trust.request;
    if (task.kind !== 'test' && task.kind !== 'clone') return;
    void start({ cwd, task: { ...task, connection: { ...task.connection, fingerprint: trust.fingerprint } } });
  };
  return { running, busy: !!running, error, cancelled: error === CANCELLED, trust: trust?.fingerprint,
    clear, confirm, cancel, start: (cwd: string, task: GitProjectTask) => void start({ cwd, task }) };
}
