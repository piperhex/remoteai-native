// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatUsage as NativeChatUsage } from './ChatUsage';
import type { ReadUsage } from '../../vendor/shared/remote-chat/usage';
import { withGuiToolWatch } from '../../vendor/shared/remote-chat/toolUpdates';

vi.mock('../../node_modules/react-native/index.js', () => ({
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Text: ({ children, accessibilityLabel }: { children: ReactNode; accessibilityLabel?: string }) =>
    <span aria-label={accessibilityLabel}>{children}</span>,
  Pressable: ({ children, onPress, accessibilityLabel, accessibilityState }: {
    children: ReactNode; onPress?: () => void; accessibilityLabel?: string; accessibilityState?: { expanded?: boolean };
  }) => <button onClick={onPress} aria-label={accessibilityLabel} aria-expanded={accessibilityState?.expanded}>
    {children}</button>,
  Platform: { OS: 'android' },
  StyleSheet: { hairlineWidth: 1 },
}));
vi.mock('../../node_modules/@expo/vector-icons/Feather.js', () => ({ default: () => null }));
vi.mock('../theme/styles', () => ({ createThemedStyles: () => () => ({}) }));
vi.mock('../theme/store', () => ({ useThemeColor: () => (value: string) => value }));
vi.mock('../i18n', async () => ({
  ...await vi.importActual<typeof import('../i18n')>('../i18n'),
  useLanguage: () => 'zh',
}));
vi.mock('./styles', () => ({ palette: {} }));
vi.mock('./ConversationPerformance', () => ({ ConversationPerformanceValues: () => null }));

const usage = { totalTokens: 1_520, estimatedCostUsd: 2.5, primaryRemainingPercent: null,
  primaryRemainingAggregated: false, providerEstimatedCost: null };
function pushed(initial: object) {
  let push!: (value: unknown) => void;
  const read = withGuiToolWatch(vi.fn(), (input, receive) => {
    expect(input).toEqual({ operation: 'usageSummary' });
    push = receive as (value: unknown) => void;
    push(initial);
    return () => {};
  });
  return { read, emit: (value: unknown) => act(async () => push(value)) };
}
const views = [
  { name: 'native settings', remainingLabel: '剩余',
    render: (read: ReadUsage) => <NativeChatUsage read={read} active ready threadId={null}
    readConversationMetrics={vi.fn()} /> },
];
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers(); vi.unstubAllGlobals();
});

it.each(views)('$name survives missing totals and recovers on the next push', async ({ render }) => {
  const { read, emit } = pushed({});
  await act(async () => root.render(render(read)));
  expect(container.textContent).not.toContain('NaN');
  expect(container.textContent).not.toContain('0 USD');
  expect(container.textContent).not.toContain('1.5K');
  expect(container.childElementCount).toBeGreaterThan(0);
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  await emit(usage);
  expect(container.textContent).toContain('1.5K');
  expect(container.textContent).toContain('2.5 USD');
  expect(read).not.toHaveBeenCalled();
});

it.each(views)('$name ignores malformed optional API estimates', async ({ render }) => {
  const read = vi.fn().mockResolvedValue({ ...usage, providerEstimatedCost: {} });
  await act(async () => root.render(render(read)));
  expect(container.textContent).toContain('1.5K');
  expect(container.textContent).toContain('2.5 USD');
  expect(container.textContent).not.toContain('API');
});

it('preserves the native accessibility summary for valid usage', async () => {
  await act(async () => root.render(views[0].render(vi.fn().mockResolvedValue(usage))));
  expect(container.querySelector('[aria-label*="1,520"]')?.getAttribute('aria-label')).toBe('今日 Token 用量：1,520');
  expect(container.textContent).toContain('2.5 USD');
});

it.each(views)('$name displays quota in its intended location', async ({ render }) => {
  const { read, emit } = pushed({ ...usage, primaryRemainingPercent: 20,
    estimatedQuota: { remainingUsd: 25, capacityUsd: 125 } });
  await act(async () => root.render(render(read)));
  expect(container.textContent).toContain('20%');
  expect(container.textContent).toContain('25 / 125 USD');
  const help = container.querySelector<HTMLButtonElement>('button[aria-label="预估额度说明"]')!;
  const explanation = '已用额度不超过总额度的 10% 时，预估结果可能有偏差。';
  expect(help.previousElementSibling?.textContent).toBe('25 / 125 USD');
  expect(container.textContent).not.toContain(explanation);
  await act(async () => help.click());
  expect(help.getAttribute('aria-expanded')).toBe('true');
  expect(container.textContent).toContain(explanation);
  await act(async () => help.click());
  expect(container.textContent).not.toContain(explanation);
  expect(container.textContent).toContain('2.5 USD');
  await emit({ ...usage, primaryRemainingPercent: 20 });
  expect(container.textContent).toContain('20%');
  expect(container.textContent).toContain('— / — USD');
  expect(container.textContent).not.toContain('25 / 125 USD');
  await emit({ ...usage, providerEstimatedCost: { amountUsd: 3, aggregated: false } });
  expect(container.textContent).toContain('API 3USD');
  expect(container.querySelector('[aria-label="预估额度说明"]')).toBeNull();
});
