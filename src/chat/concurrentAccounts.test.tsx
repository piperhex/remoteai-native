// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ChatUsageContext, useConnectedUsage } from '../../vendor/shared/remote-chat/ChatUsageContext';
import { useChatUsage } from '../../vendor/shared/remote-chat/client/useChatUsage';
import { useChatAccount } from '../../vendor/shared/remote-chat/client/useChatAccount';
import { concurrentAccounts, readAccountUsage } from '../../vendor/shared/remote-chat/testing/concurrentAccounts';

it('keeps phone identity, quota and credits on one response across in-flight switches', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  const root = createRoot(document.createElement('div'));
  const snapshot = await concurrentAccounts.read();
  const claude = snapshot.choices.find(choice => choice.id === 'claude')!;
  claude.active = true;
  let finish!: (value: unknown) => void;
  const read = vi.fn((id?: string) => id === 'pending'
    ? new Promise<unknown>(resolve => { finish = resolve; }) : readAccountUsage(id));
  let account!: ReturnType<typeof useChatAccount>;
  let usage!: ReturnType<typeof useConnectedUsage>;
  function Phone() {
    account = useChatAccount(snapshot, '?');
    usage = useConnectedUsage();
    expect(useChatAccount(snapshot, '?', 'claude').current).toBe(claude);
    return null;
  }
  function Page({ id, active }: { id: string; active: boolean }) {
    const status = useChatUsage(read, active, id);
    return <ChatUsageContext.Provider value={{ ...status, visible: active }}><Phone /></ChatUsageContext.Provider>;
  }
  const render = (id: string, active = true) => act(async () => root.render(<Page id={id} active={active} />));
  try {
    await render('robin');
    expect(account.initials).toBe('ro');
    expect(account.choices.map(choice => choice.id)).toEqual(['alex', 'robin', 'backup']);
    expect(usage?.usage).toMatchObject({ accountCredits: { balance: '78' }, primaryRemainingPercent: 42,
      estimatedQuota: { remainingUsd: 8.4, capacityUsd: 20 } });
    await render('pending');
    await render('alex');
    await render('backup');
    expect(account.current).toBeUndefined();
    expect(account.concurrent).toBeDefined();
    expect(usage?.usage).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(read).toHaveBeenCalledTimes(2);
    await act(async () => finish(await readAccountUsage('alex')));
    expect(read.mock.calls).toEqual([['robin'], ['pending'], ['backup']]);
    expect(account.initials).toBe('Te');
    expect(usage?.usage?.providerEstimatedCost?.amountUsd).toBe(4.5);
    expect(usage?.usage?.estimatedQuota).toBeUndefined();
    expect(usage?.usage?.accountCredits).toBeUndefined();
    await render('legacy');
    expect(account.current?.id).toBe('alex');
    expect(account.concurrent).toBeUndefined();
    expect(account.choices).toHaveLength(snapshot.choices.length);
    await render('legacy', false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(read).toHaveBeenCalledTimes(4);
    expect(usage?.usage).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
