import { useEffect, useMemo, useState } from 'react';
import { defaultText } from '../localization/messages';
import type { CliUpdatePolicy } from '../cli/installerState';
import type { CliRelease, GuiToolsClient, RemoteCliStatus } from './guiTools';
import { sameToolSnapshot } from './sameToolSnapshot';

const EMPTY_STATUS: RemoteCliStatus = { version: null, installing: false, progress: null, error: '' };

export function useRemoteCliInstaller(client: GuiToolsClient, active: boolean) {
  const [status, setStatus] = useState(EMPTY_STATUS);
  const [release, setRelease] = useState<CliRelease | null>(null);
  const [checking, setChecking] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [revision, setRevision] = useState(0);
  const scope = useMemo(() => ({ active: false, epoch: 0, mutation: 0, readMutation: 0, busy: false,
    reading: undefined as Promise<RemoteCliStatus> | undefined }), [client]);
  useEffect(() => {
    setStatus(EMPTY_STATUS); setRelease(null); setError(''); setReadError('');
  }, [client]);
  useEffect(() => {
    scope.active = active; setChecked(false); setChecking(false); setSavingPolicy(false);
    return () => { scope.active = false; scope.epoch += 1; };
  }, [scope, active]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const mutation = scope.mutation;
    let latest: RemoteCliStatus | undefined;
    let pushes = 0;
    const receive = (next: RemoteCliStatus) => {
      if (cancelled || scope.busy || mutation !== scope.mutation) return;
      if (sameToolSnapshot(latest, next)) return;
      latest = next;
      setStatus(next); setReadError(''); setChecked(true);
      // A completed release remains visible after the host clears its pending update.
      if (next.policy?.mode === 'pinned') setRelease(null);
      else if (next.release !== undefined) setRelease(previous =>
        next.release ?? (previous?.version === next.version ? previous : null));
    };
    const legacy = async () => {
      if (cancelled || mutation !== scope.mutation) return;
      if (!scope.reading) scope.readMutation = mutation;
      const readMutation = scope.readMutation;
      const started = pushes;
      try {
        const pending = scope.reading ??= client.status();
        const next = await pending.finally(() => { if (scope.reading === pending) scope.reading = undefined; });
        if (readMutation === mutation && started === pushes) receive(next);
      } catch {
        if (!cancelled && readMutation === scope.mutation && started === pushes) {
          latest = undefined;
          setReadError('client.app.couldNotReadTheCodexVersionMakeSureRemoteAi');
        }
      } finally {
        if (!cancelled) setChecked(true);
      }
    };
    const stop = client.watch?.<RemoteCliStatus>({ operation: 'guiCliStatus' }, next => {
      pushes++;
      receive(next);
    }, () => { void legacy(); });
    if (!stop) void legacy();
    return () => { cancelled = true; stop?.(); };
  }, [client, active, revision, scope]);

  const check = async () => {
    if (!scope.active || scope.busy || status.installing || status.policy?.mode === 'pinned') return;
    const epoch = scope.epoch;
    const current = () => scope.active && scope.epoch === epoch;
    scope.mutation += 1;
    scope.busy = true; setChecking(true); setError('');
    try {
      const next = await client.release();
      if (current()) { scope.mutation += 1; setRelease(next); }
    }
    catch { if (current()) setError(defaultText('client.app.couldNotCheckForCodexUpdatesTryAgainLater')); }
    finally {
      scope.busy = false;
      if (current()) { setChecking(false); setRevision(value => value + 1); }
    }
  };
  const install = async () => {
    if (!scope.active || !checked || readError || !release || release.version === status.version
      || status.policy?.mode === 'pinned'
      || scope.busy || status.installing) return;
    const epoch = scope.epoch;
    const current = () => scope.active && scope.epoch === epoch;
    scope.mutation += 1;
    scope.busy = true; setStatus(value => ({ ...value, installing: true, progress: null })); setError('');
    try {
      const next = await client.install(release.version);
      if (current()) { scope.mutation += 1; setStatus(next); }
    }
    catch (reason) {
      if (current()) {
        setStatus(value => ({ ...value, installing: false }));
        setError(reason instanceof Error ? reason.message : 'client.app.theCodexUpdateDidNotFinishTryAgainLater');
      }
    } finally {
      scope.busy = false;
      if (current()) setRevision(value => value + 1);
    }
  };
  const setPolicy = async (policy: CliUpdatePolicy) => {
    if (!scope.active || !checked || readError || !status.policy || scope.busy || status.installing) return false;
    const epoch = scope.epoch;
    const current = () => scope.active && scope.epoch === epoch;
    scope.mutation += 1;
    scope.busy = true; setSavingPolicy(true); setError('');
    try {
      const next = await client.setPolicy(policy);
      if (!current()) return false;
      scope.mutation += 1;
      setStatus(next);
      setRelease(next.release ?? null);
      return !next.error;
    } catch (reason) {
      if (current()) setError(reason instanceof Error ? reason.message : 'client.cliVersions.saveFailed');
      return false;
    } finally {
      scope.busy = false;
      if (current()) { setSavingPolicy(false); setRevision(value => value + 1); }
    }
  };
  return { ...status, error: error || status.error || readError, release, checking, checked,
    readable: checked && !readError, check, install, setPolicy, versions: client.versions, savingPolicy };
}
