import { useEffect, useRef, useState } from 'react';
import { callProject, CANCELLED, UPDATE_HOST, type GitProgress, type GitProjectResult, type GitProjectTask } from './project';
import type { SyncClient } from './sync';

const interval = 550;
interface Pending { id?: string; cancel: boolean; wake?: () => void }
type Running = { action: GitProjectTask['kind']; progress: GitProgress; cancelling?: boolean };
type Request = { task: GitProjectTask; cwd: string };
type Handler = (reply: GitProjectResult, task: GitProjectTask) => void;

function tick(pending: Pending) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(resolve, interval);
    pending.wake = () => { clearTimeout(timer); resolve(); };
  });
}

/** The worker outlives a single RPC. Poll sequentially and never resend a start
 * on a broken link, which could otherwise create a second checkout. */
export function useGitProjectJob(sync: SyncClient | undefined, onResult: Handler) {
  const [running, setRunning] = useState<Running>();
  const [error, setError] = useState('');
  const [trust, setTrust] = useState<{ fingerprint: string; request: Request }>();
  const active = useRef<Pending>();
  const latest = useRef(onResult);
  latest.current = onResult;
  useEffect(() => () => {
    const job = active.current;
    if (job) { job.cancel = true; job.wake?.(); }
    active.current = undefined;
  }, []);
  const clear = () => { setError(''); setTrust(undefined); };
  const start = async ({ cwd, task }: Request) => {
    if (active.current) return;
    const job: Pending = { cancel: false };
    active.current = job;
    clear();
    setRunning({ action: task.kind, progress: { kind: 'running', phase: 'starting' } });
    try {
      const first = await callProject(sync, cwd, { action: 'startProject', task });
      if (first.kind !== 'started') throw new Error(UPDATE_HOST);
      job.id = first.job;
      let sentCancel = false;
      for (;;) {
        const cancel = job.cancel && !sentCancel;
        if (cancel) sentCancel = true;
        const reply = await callProject(sync, cwd, { action: cancel ? 'cancelProject' : 'projectStatus', job: job.id });
        if (active.current !== job) {
          if (job.cancel && !sentCancel) await callProject(sync, cwd, { action: 'cancelProject', job: job.id });
          return;
        }
        if (reply.kind === 'started') throw new Error(UPDATE_HOST);
        if (reply.kind === 'trust') {
          setTrust({ fingerprint: reply.fingerprint, request: { task, cwd } });
          return;
        }
        if (reply.kind !== 'running') { latest.current(reply, task); return; }
        setRunning({ action: task.kind, progress: reply, cancelling: job.cancel });
        if (!job.cancel || sentCancel) await tick(job);
      }
    } catch (reason) {
      if (active.current !== job) return;
      const message = reason instanceof Error ? reason.message : String(reason);
      const safe = /^client\.(gitProject|gitSync|gitExtras|git|errors|errorsCodexGui)\.\w+$/.test(message);
      setError(safe ? message : job.id ? 'client.gitProject.interrupted' : UPDATE_HOST);
    } finally {
      if (active.current === job) { active.current = undefined; setRunning(undefined); }
    }
  };
  const cancel = () => {
    const operation = active.current;
    if (!operation || operation.cancel) return;
    operation.cancel = true;
    operation.wake?.();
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
