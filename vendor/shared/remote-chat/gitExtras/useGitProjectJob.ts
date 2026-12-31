import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { callProject, CANCELLED, projectReply, UPDATE_HOST,
  type GitProgress, type GitProjectResult, type GitProjectTask } from './project';
import { monitorProject } from './projectMonitor';
import type { SyncClient } from './sync';

interface Pending { cancel: boolean; monitor?: ReturnType<typeof monitorProject> }
interface Running {
  action: GitProjectTask['kind'];
  progress: GitProgress;
  cancelling?: boolean;
  interruption?: ReturnType<typeof interruptionMessage>;
  manual?: boolean;
  refreshing?: boolean;
}
type Request = { task: GitProjectTask; cwd: string };
type Handler = (reply: GitProjectResult, task: GitProjectTask) => void;

function interruptionMessage(action: GitProjectTask['kind']) {
  return action === 'clone' || action === 'init'
    ? 'client.gitProject.interrupted' : 'client.settings.disconnectedReconnectToCheckTheResult';
}

/** The host owns the worker. Reconnect its status subscription without repeating a checkout. */
export function useGitProjectJob(sync: SyncClient | undefined, onResult: Handler, connected = true) {
  const [running, setRunning] = useState<Running>();
  const [error, setError] = useState('');
  const [trust, setTrust] = useState<{ fingerprint: string; request: Request }>();
  const active = useRef<Pending>();
  const available = useRef(connected);
  available.current = connected;
  const latest = useRef(onResult);
  latest.current = onResult;
  const clear = () => { setError(''); setTrust(undefined); };
  useLayoutEffect(() => {
    setRunning(undefined);
    setTrust(undefined);
    setError('');
    return () => {
      const job = active.current;
      active.current = undefined;
      if (job && !job.cancel) { job.cancel = true; job.monitor?.cancel(); }
      job?.monitor?.close();
    };
  }, [sync]);
  useLayoutEffect(() => {
    active.current?.monitor?.setConnected(connected);
  }, [connected]);
  const start = async ({ cwd, task }: Request) => {
    if (active.current) return;
    const job: Pending = { cancel: false };
    active.current = job;
    clear();
    setRunning({ action: task.kind, progress: { kind: 'running', phase: 'starting' } });
    const finish = () => {
      active.current = undefined;
      job.monitor?.close();
      setRunning(undefined);
    };
    const fail = (reason: unknown) => {
      if (active.current !== job) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      const safe = /^client\.(gitProject|gitSync|gitExtras|git|errors|errorsCodexGui)\.\w+$/.test(message);
      setError(safe ? message : job.monitor ? interruptionMessage(task.kind) : UPDATE_HOST);
      finish();
    };
    const receive = (reply: ReturnType<typeof projectReply>) => {
      if (active.current !== job) return;
      if (reply.kind === 'started') { fail(UPDATE_HOST); return; }
      if (reply.kind === 'running') {
        setRunning(value => value && { ...value, progress: reply, cancelling: job.cancel, interruption: undefined });
        return;
      }
      if (reply.kind === 'trust') setTrust({ fingerprint: reply.fingerprint, request: { task, cwd } });
      else latest.current(reply, task);
      finish();
    };
    try {
      const first = await callProject(sync, cwd, { action: 'startProject', task });
      if (!sync || first.kind !== 'started') throw new Error(UPDATE_HOST);
      job.monitor = monitorProject(sync, cwd, first.job, {
        receive, fail,
        manual: refreshing => setRunning(value => value && { ...value, manual: true, refreshing }),
        interrupted: cancel => {
          if (cancel) job.cancel = false;
          setRunning(value => value && {
            ...value, cancelling: job.cancel, interruption: interruptionMessage(value.action),
          });
        },
      });
      if (job.cancel) job.monitor.cancel();
      if (active.current !== job) { job.monitor.close(); return; }
      job.monitor.setConnected(available.current);
    } catch (reason) { fail(reason); }
  };
  const cancel = useCallback(() => {
    const operation = active.current;
    if (!operation || operation.cancel || !available.current) return;
    operation.cancel = true;
    operation.monitor?.cancel();
    setRunning(value => value && { ...value, cancelling: true });
  }, []);
  const refresh = useCallback(() => active.current?.monitor?.refresh(), []);
  const confirm = () => {
    if (!trust) return;
    const { cwd, task } = trust.request;
    if (task.kind !== 'test' && task.kind !== 'clone') return;
    void start({ cwd, task: { ...task, connection: { ...task.connection, fingerprint: trust.fingerprint } } });
  };
  const visible = useMemo<Running | undefined>(() => running && !connected
    ? { ...running, interruption: 'client.settings.disconnectedReconnectToCheckTheResult' }
    : running, [running, connected]);
  return { running: visible, connected, busy: !!running, error, cancelled: error === CANCELLED,
    trust: trust?.fingerprint, clear, confirm, cancel, refresh,
    start: (cwd: string, task: GitProjectTask) => void start({ cwd, task }) };
}
