import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageKey } from '../localization/messages';
import { failure, type Destination, type Edit, type InboxEntry, type IssuedKey, type NewHook, type Snapshot,
  type Webhook, type WebhookApi } from './protocol';
import type { Compose, OpenInboxThread, ReferenceRequest } from './reference';
import { INBOX_CHANGED } from './pending';

export type Dialog =
  | { kind: 'create' }
  | { kind: 'project'; hook: Webhook }
  | { kind: 'rotate' | 'delete'; hook: Webhook }
  | { kind: 'remove'; entry: InboxEntry }
  | { kind: 'forward'; entries: InboxEntry[]; append: boolean }
  | { kind: 'issued'; credentials: IssuedKey; rotated: boolean };

function useDashboard(client: WebhookApi, active: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [problem, setProblem] = useState<MessageKey>();
  const [loading, setLoading] = useState(false);
  const running = useRef(false);
  const again = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async (manual = true) => {
    if (running.current) {
      if (manual) again.current = true;
      return;
    }
    running.current = true;
    if (manual) setLoading(true);
    const request = generation.current;
    try {
      const data = await client.snapshot();
      if (request !== generation.current) return;
      setSnapshot(data);
      setProblem(undefined);
    } catch (error) {
      if (request === generation.current) setProblem(failure(error));
    } finally {
      running.current = false;
      setLoading(false);
      if (again.current) {
        again.current = false;
        void refresh(false);
      }
    }
  }, [client]);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const changed = () => { void refresh(); };
    const check = () => { if (!document.hidden) void refresh(false); };
    window.addEventListener(INBOX_CHANGED, changed);
    document.addEventListener('visibilitychange', check);
    return () => {
      generation.current++;
      again.current = false;
      window.removeEventListener(INBOX_CHANGED, changed);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, refresh]);
  return { snapshot, problem, loading, refresh };
}

export function useWebhooks(client: WebhookApi, actions: { openThread: OpenInboxThread; compose: Compose },
  mobile = false, active = true) {
  const dashboard = useDashboard(client, active);
  const [tab, setTab] = useState<'inbox' | 'hooks'>('inbox');
  const [selected, setSelected] = useState<string>();
  const [batch, setBatch] = useState<Map<string, boolean>>();
  const [dialog, setDialog] = useState<Dialog>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey>();
  const submitting = useRef(false);
  const open = (next?: Dialog) => {
    setDialog(next);
    setError(undefined);
  };
  const changeTab = useCallback((next: typeof tab, id?: string) => {
    setTab(next);
    setSelected(id);
    setBatch(undefined);
    setError(undefined);
  }, []);
  const submit = async (operation: () => Promise<Dialog | void>, refresh = true) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const next = await operation();
      open(next || undefined);
      if (refresh) void dashboard.refresh();
    } catch (cause) {
      const issue = failure(cause);
      setError(issue);
      if (issue === 'client.webhooks.batchChanged') void dashboard.refresh();
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  };
  const issue = (input: NewHook | { id: string }) => submit(async () => {
    const rotated = 'id' in input;
    const credentials = rotated ? await client.rotate(input.id) : await client.create(input);
    changeTab('hooks', credentials.id);
    return { kind: 'issued', credentials, rotated };
  });
  const edit = (action: Edit, id: string) => submit(async () => {
    await client.edit(action, id);
    if (action === 'delete' || action === 'remove') setSelected(undefined);
  });
  const compose = (request: ReferenceRequest) => submit(async () => {
    await actions.compose(request);
    setBatch(undefined);
  }, false);
  const saveTarget = (hook: Webhook, target: Destination) => submit(() => hook.deviceId === target.deviceId
    ? client.setProject(hook.id, target.cwd ?? '') : client.setTarget(hook.id, target));
  const host = (deviceId: string | null) => dashboard.snapshot?.computers.find(item => item.deviceId === deviceId);
  const project = (entry: InboxEntry) => entry.cwd || dashboard.snapshot?.hooks.find(item =>
    item.id === entry.hookId && item.deviceId === entry.deviceId)?.defaultCwd;
  const available = (entry: InboxEntry) => {
    if (dashboard.snapshot?.forwardTargets && !entry.threadId) {
      return dashboard.snapshot.computers.some(item => item.connected &&
        (!entry.forwardDeviceId || item.deviceId === entry.forwardDeviceId));
    }
    const computer = host(entry.deviceId);
    return !!computer?.connected && (!!entry.threadId || !project(entry) || computer.projects);
  };
  const items = tab === 'inbox' ? dashboard.snapshot?.messages : dashboard.snapshot?.hooks;
  const selection = mobile && !items?.some(item => item.id === selected) ? undefined : selected;
  return { ...dashboard, client, mobile, tab, changeTab, selected: selection, select: setSelected, dialog, open,
    busy, error, clearError: () => setError(undefined), issue, edit, compose, openThread: actions.openThread,
    saveTarget, host, project, available, batch, setBatch };
}
export type Manager = ReturnType<typeof useWebhooks>;
