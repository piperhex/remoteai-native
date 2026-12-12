import React, { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatMessages } from './ChatMessages';
import { ChatWelcome, welcomeLayout } from './ChatWelcome';
import { conversationEntries } from './turnPresentation';
import type { TimelineEntry } from './activityTimeline';
import type { Item, Turn } from './types';
import { CONTINUE_MESSAGE } from '../../vendor/shared/remote-chat/composerAction';
import { useStyles } from './styles';
import { mergeHistory } from '../../vendor/shared/remote-chat/client/history';
const styles = useStyles();

const state = vi.hoisted(() => ({ selection: null as unknown, inline: new Map<string, boolean>(),
  scroll: vi.fn(), dismiss: vi.fn(), footerLayout: vi.fn() }));
vi.mock('react', async importOriginal => ({ ...await importOriginal<typeof import('react')>(),
  memo: <T,>(component: T) => component,
  useMemo: <T,>(compute: () => T) => compute(),
  useCallback: <T,>(callback: T) => callback,
  useState: () => [state.selection, (value: unknown) => { state.selection = value; }],

  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));
vi.mock('react-native', () => ({ ActivityIndicator: 'Spinner', FlatList: 'FlatList', Pressable: 'Pressable',
  Platform: { OS: 'android' },
  RefreshControl: 'RefreshControl', Text: 'Text', View: 'View', Keyboard: { dismiss: state.dismiss },
  StyleSheet: { create: <T,>(value: T) => value },
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
vi.mock('./ChatMessage', () => ({ ChatActivityRow: 'ActivityRow', ChatMessage: 'Message' }));
vi.mock('./ChatWorkDrawer', () => ({ ChatWorkDrawer: 'WorkDrawer' }));
vi.mock('./ChatToolDetails', () => ({ ChatToolDetails: 'ToolDetails' }));
vi.mock('./ChatProcessSummary', () => ({ ChatProcessSummary: 'ProcessSummary' }));
vi.mock('./ChatTurnSummary', () => ({ ChatTurnDuration: 'Duration', ChatTurnSummary: 'Summary' }));
vi.mock('./ChatTurnDetails', () => ({ ChatTurnDetails: 'TurnDetails' }));
vi.mock('./ChatRequestError', () => ({ ChatRequestError: 'RequestError' }));
vi.mock('./useChatDetailSelection', () => ({ useChatDetailSelection: (active: boolean) => ({
  selection: active ? state.selection : null,
  open: (value: unknown) => { if (active) { state.dismiss(); state.selection = value; } },
  close: () => { state.selection = null; },
}) }));
vi.mock('./useConversationEntries', () => ({ useConversationEntries: (turns: Turn[]) => ({
  entries: conversationEntries(turns, state.inline), hasObservedLiveTurn: true,
  setInline: (id: string, inline: boolean) => { state.inline.set(id, inline); },
}) }));
vi.mock('./useChatScroll', () => ({ useChatScroll: (options: unknown) => {
  state.scroll(options);
  return { list: { current: null }, initializing: false, onItemLayout: vi.fn(), scrollEventThrottle: 16,
    onFooterLayout: state.footerLayout, historyBottomSpace: 120 };
} }));

interface ListProps {
  data: TimelineEntry[]; renderItem: (props: { item: TimelineEntry }) => ReactElement; scrollEventThrottle: number;
  ListFooterComponent: ReactElement<{ children?: ReactNode; onLayout: () => void; style: unknown }>;
  ListEmptyComponent: ReactNode; contentContainerStyle: unknown;
  ListHeaderComponent: ReactNode; refreshControl?: ReactNode;
}
interface DrawerProps { entry: { items: Item[] }; onClose: () => void }
interface DetailProps { item: Item }
interface ActivityProps { item: Item; count: number; running: boolean; onOpen: () => void }

beforeEach(() => {
  state.selection = null;
  state.inline.clear();
  vi.clearAllMocks();
  vi.stubGlobal('React', React);
});
afterEach(() => vi.unstubAllGlobals());

function findElement<Props>(node: ReactNode, type: string): ReactElement<Props> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === type) return child as ReactElement<Props>;
    const found = findElement<Props>(child.props.children, type);
    if (found) return found;
  }
  return undefined;
}

function element<Props>(node: ReactNode, type: string): ReactElement<Props> {
  const result = findElement<Props>(node, type);
  if (!result) throw new Error(`Missing ${type}`);
  return result;
}

const command = (id: string, status = 'completed'): Item => ({ id, type: 'commandExecution', status,
  command: `echo ${id}`, aggregatedOutput: `output-${id}` });
const render = (turn: Turn) => ChatMessages({ thread: { id: 'thread', cwd: '', preview: '', updatedAt: 0,
  turns: [turn] }, loading: false, loadingMore: false, hasMore: false });

it('anchors failures outside collapsed work and opens the selected error record', () => {
  const turn: Turn = { id: 'turn', status: 'failed', items: [command('before'), command('after')],
    plan: [{ step: 'Check changes', status: 'inProgress' }], requestErrors: [
      { id: 'first-error', afterItemId: 'before', itemCount: 1, willRetry: false, error: { message: 'HTTP 502' } },
      { id: 'last-error', afterItemId: 'after', itemCount: 2, willRetry: false, error: { message: 'HTTP 503' } },
    ] };
  state.inline.set(turn.id, false);
  const list = element<ListProps>(render(turn), 'FlatList').props;
  expect(list.data.map(entry => entry.kind)).toEqual(['work', 'error', 'work', 'error', 'summary']);
  const cell = list.renderItem({ item: list.data[1] }) as ReactElement<{ children: ReactElement }>;
  const row = cell.props.children;
  const component = row.type as (props: unknown) => ReactElement;
  const group = component(row.props);
  const renderGroup = group.type as (props: unknown) => ReactElement<{ onOpen: () => void }>;
  renderGroup(group.props).props.onOpen();
  expect(element<{ errorId: string }>(render(turn), 'TurnDetails').props.errorId).toBe('first-error');
});

it('keeps retries before the summary through empty placeholders and clears them on recovery', () => {
  const turn: Turn = { id: 'turn', status: 'inProgress', items: [command('before'),
    { id: 'empty', type: 'reasoning', summary: [] }], plan: [{ step: 'Check', status: 'inProgress' }],
  requestErrors: [{ id: 'retry', afterItemId: 'before', itemCount: 1, willRetry: true,
    error: { message: 'HTTP 502' } }] };
  const list = element<ListProps>(render(turn), 'FlatList').props;
  expect(list.data.map(entry => entry.kind)).toEqual(['work', 'process', 'error', 'summary']);
  const recovered = { ...turn, items: [...turn.items,
    { id: 'resumed', type: 'agentMessage', text: 'Resumed' }] };
  expect(element<ListProps>(render(recovered), 'FlatList').props.data.some(entry => entry.kind === 'error')).toBe(true);
});

it('passes the initial positioning event frequency through to the native list', () => {
  const tree = render({ id: 'turn', status: 'completed', items: [command('single')] });
  expect(element<ListProps>(tree, 'FlatList').props.scrollEventThrottle).toBe(16);
});

it('keeps history readable during pagination without either loading spinner', () => {
  const tree = ChatMessages({ thread: { id: 'chat', cwd: '', preview: '', updatedAt: 1,
    turns: [{ id: 'turn', status: 'completed', items: [command('existing')] }] },
    loading: true, loadingMore: true, hasMore: true });
  const list = element<ListProps>(tree, 'FlatList').props;
  expect(list.refreshControl).toBeUndefined();
  expect(findElement(tree, 'Spinner')).toBeUndefined();
  expect(findElement(list.ListHeaderComponent, 'Spinner')).toBeUndefined();
  expect(element<{ disabled: boolean }>(list.ListHeaderComponent, 'Pressable').props.disabled).toBe(true);
  expect(element<{ children: string }>(list.ListHeaderComponent, 'Text').props.children).toBe('加载中…');
  expect(list.data.length).toBeGreaterThan(0);
});

it('removes obsolete running activities when completed PC history replaces a waiting turn', () => {
  const live = { id: 'thread', cwd: '', preview: '', updatedAt: 1, turns: [
    { id: 'waiting', status: 'inProgress', items: [command('stale', 'inProgress')] },
  ] };
  const snapshot = { ...live, status: { type: 'notLoaded' }, turns: [
    { id: 'continued', status: 'completed', items: [
      { id: 'reply', type: 'agentMessage', phase: 'final_answer' as const, text: '测试成功' },
    ] },
  ] };
  const tree = ChatMessages({ thread: mergeHistory(snapshot, live, live) });
  const entries = element<ListProps>(tree, 'FlatList').props.data;
  expect(entries.some(entry => entry.turn.status === 'inProgress')).toBe(false);
  expect(entries.flatMap(entry => entry.kind === 'message' ? [entry.item.text] : [])).toEqual(['测试成功']);
});

it('renders an interrupted answer before the supplement and newer progress after a history refresh', () => {
  const turn: Turn = { id: 'turn', status: 'inProgress', items: [
    { id: 'user', type: 'userMessage', text: 'Check downloads' },
    { id: 'partial', type: 'agentMessage', phase: 'final_answer', text: 'Partial earlier answer' },
    { id: 'supplement', type: 'userMessage', text: 'Add pipelining' },
    { id: 'progress', type: 'agentMessage', phase: 'commentary', text: 'Implementing pipelining' },
  ] };
  const live = { id: 'thread', cwd: '', preview: '', updatedAt: 1, turns: [turn] };
  const snapshot = { ...live, turns: [{ ...turn, items: turn.items.filter(item => item.id !== 'partial') }] };
  const merged = mergeHistory(snapshot, live, live);
  const entries = element<ListProps>(render(merged.turns![0]), 'FlatList').props.data;
  expect(entries.flatMap(entry => entry.kind === 'message' || entry.kind === 'process' ? [entry.item.id] : []))
    .toEqual(['user', 'partial', 'supplement', 'progress']);
});

it.each(['interrupted', 'failed'])('hides the automatic retry message after %s while keeping replies', (status) => {
  const stopped: Turn = { id: 'stopped', status, error: { message: 'HTTP 502' }, items: [] };
  const continuation: Item = { id: 'continue', type: 'userMessage',
    content: [{ type: 'text', text: CONTINUE_MESSAGE }] };
  const reply: Item = { id: 'reply', type: 'agentMessage', phase: 'final_answer', text: '回复' };
  for (const nextStatus of ['inProgress', 'completed']) {
    const tree = ChatMessages({ thread: { id: 'thread', cwd: '', preview: '', updatedAt: 0, turns: [stopped,
      { id: 'retry', status: nextStatus, items: [continuation, reply, { ...continuation, id: 'steer' }] },
    ] } });
    const entries = element<ListProps>(tree, 'FlatList').props.data;
    expect(entries.flatMap(entry => entry.kind === 'message' ? [entry.item.id] : [])).toEqual(['reply', 'steer']);
    expect(entries.some(entry => entry.kind === 'summary' && entry.turn.id === stopped.id)).toBe(true);
  }
});

it('keeps progress in the scrolling footer and preserves the history spacer and layout measurement', () => {
  const processing = <span>正在生成回复 · 12秒 (共计42秒)</span>;
  const tree = ChatMessages({ thread: { id: 'thread', cwd: '', preview: '', updatedAt: 0,
    turns: [{ id: 'turn', status: 'inProgress', items: [{ id: 'reply', type: 'agentMessage', text: '回复' }] }] },
    processing });
  const list = element<ListProps>(tree, 'FlatList').props;
  expect(list.data.at(-1)).toMatchObject({ item: { id: 'reply' } });
  expect(list.ListFooterComponent.props.children).toBe(processing);
  expect(list.ListFooterComponent.props.style).toEqual([styles.messageFooter, { paddingBottom: 120 }]);
  list.ListFooterComponent.props.onLayout();
  expect(state.footerLayout).toHaveBeenCalledOnce();
  expect(findElement(tree, 'span')).toBeUndefined();
});

it('centers the welcome without a fixed list height, duplicate insets or a message footer', () => {
  const list = element<ListProps>(ChatMessages({ thread: null }), 'FlatList').props;
  expect(list.contentContainerStyle).toMatchObject({ flexGrow: 1, justifyContent: 'center' });
  expect(list.contentContainerStyle).not.toHaveProperty('flex');
  expect(isValidElement(list.ListEmptyComponent) && list.ListEmptyComponent.type).toBe(ChatWelcome);
  expect(styles.welcome).toMatchObject({ flexShrink: 0 });
  expect(styles.welcome).not.toHaveProperty('padding');
  expect(list.ListFooterComponent).toBeNull();
  for (const style of [styles.welcomeTitle, styles.welcomeHint]) {
    expect(style).toMatchObject({ includeFontPadding: true, textAlign: 'center' });
    expect(style).not.toHaveProperty('lineHeight');
  }
  const loading = element<ListProps>(ChatMessages({ thread: null, loading: true }), 'FlatList').props;
  expect(loading.ListEmptyComponent).toBeNull();
});

it('keeps whole welcome lines as the keyboard, queue and wrapped hint change height', () => {
  const full = { icon: true, title: true, hint: true };
  expect(welcomeLayout(170, 32, 28)).toMatchObject(full);
  expect(welcomeLayout(93, 32, 28)).toMatchObject({ ...full, icon: false });
  expect(welcomeLayout(93, 32, 56)).toMatchObject({ icon: false, title: true, hint: false });
  expect(welcomeLayout(31, 32, 28)).toMatchObject({ icon: false, title: false, hint: false });
  expect(welcomeLayout(360, 32, 56)).toMatchObject(full);
});

it('shows progress instead of the empty welcome and removes it when the reply completes', () => {
  const processing = <span>正在等待响应</span>;
  const waiting = element<ListProps>(ChatMessages({ thread: null, processing }), 'FlatList').props;
  expect(waiting.ListEmptyComponent).toBeNull();
  expect(waiting.contentContainerStyle).toBe(styles.messages);
  expect(waiting.ListFooterComponent.props.children).toBe(processing);
  const completed = element<ListProps>(render({ id: 'turn', status: 'completed',
    items: [{ id: 'reply', type: 'agentMessage', text: '回复完成' }] }), 'FlatList').props;
  expect(completed.ListFooterComponent.props.children).toBeUndefined();
});

it.each([false, true])('keeps progress with the latest turn when its summary is %s', (hasSummary) => {
  const processing = <span>等待响应</span>;
  const old: Turn = { id: 'old', status: 'inProgress', items: [command('old-command')],
    plan: [{ step: 'Earlier task', status: 'completed' }] };
  const latest: Turn = { id: 'latest', status: 'inProgress', items: [
    { id: 'continue', type: 'userMessage', text: CONTINUE_MESSAGE }, command('latest-command'),
  ], plan: hasSummary ? [{ step: 'Continued task', status: 'inProgress' }] : undefined };
  const tree = ChatMessages({ thread: { id: 'thread', cwd: '', preview: '', updatedAt: 0,
    turns: [old, latest] }, processing });
  const list = element<ListProps>(tree, 'FlatList').props;
  const progressRows = list.data.filter(entry => {
    const cell = list.renderItem({ item: entry }) as ReactElement<{ children: ReactElement }>;
    const row = cell.props.children;
    const component = row.type as (props: unknown) => ReactElement;
    return Boolean(findElement(component(row.props), 'span'));
  });
  expect(progressRows.map(entry => entry.id)).toEqual(hasSummary ? ['latest:summary'] : []);
  expect(list.ListFooterComponent.props.children).toBe(hasSummary ? null : processing);
});

function activityRow(tree: ReactNode): ActivityProps {
  const list = element<ListProps>(tree, 'FlatList').props;
  const group = list.data.find(entry => entry.kind === 'activities');
  if (!group) throw new Error('Missing activity group');
  const cell = list.renderItem({ item: group }) as ReactElement<{ children: ReactElement }>;
  const row = cell.props.children;
  // Exercise the real row callbacks; native layout and drawing remain outside this test.
  const component = row.type as (props: unknown) => ReactElement<ActivityProps>;
  return component(row.props).props;
}

it('opens grouped commands in one drawer and keeps its items current through completion', () => {
  const live: Turn = { id: 'turn', status: 'inProgress', items: [command('first'), command('second', 'inProgress')] };
  let tree = render(live);
  expect(findElement(tree, 'WorkDrawer')).toBeUndefined();
  const row = activityRow(tree);
  expect(row.item.id).toBe('second');
  expect(row.count).toBe(2);
  row.onOpen();
  tree = render(live);
  const drawer = element<DrawerProps>(tree, 'WorkDrawer').props;
  expect(drawer.entry.items.map(item => item.id)).toEqual(['first', 'second']);
  expect(findElement(tree, 'ToolDetails')).toBeUndefined();
  const updated = { ...live, items: [command('first'), command('second'), command('third', 'inProgress')] };
  tree = render(updated);
  expect(element<DrawerProps>(tree, 'WorkDrawer').props.entry.items).toHaveLength(3);
  expect(activityRow(tree).item.id).toBe('third');
  expect(state.scroll).toHaveBeenLastCalledWith(expect.objectContaining({ latestItemId: 'turn:activities:first' }));
  const completed = render({ ...updated, status: 'completed', items: updated.items.map(item => ({
    ...item, status: 'completed',
  })) });
  expect(element<DrawerProps>(completed, 'WorkDrawer').props.entry.items.every(item => item.status === 'completed'))
    .toBe(true);
  expect(activityRow(completed).running).toBe(false);
  element<DrawerProps>(completed, 'WorkDrawer').props.onClose();
  expect(findElement(render(updated), 'WorkDrawer')).toBeUndefined();
});

it('continues opening a single command directly without a group drawer', () => {
  const tree = render({ id: 'turn', status: 'inProgress', items: [command('single', 'inProgress')] });
  const list = element<ListProps>(tree, 'FlatList').props;
  expect(list.data.some(entry => entry.kind === 'activities')).toBe(false);
  const message = list.data.find(entry => entry.kind === 'process');
  if (!message) throw new Error('Missing single command');
  const cell = list.renderItem({ item: message }) as ReactElement<{ children: ReactElement }>;
  const component = cell.props.children.type as (props: unknown) => ReactElement<{ onOpen: (id: string) => void }>;
  component(cell.props.children.props).props.onOpen('single');
  const opened = render({ id: 'turn', status: 'inProgress', items: [command('single', 'inProgress')] });
  expect(element<DetailProps>(opened, 'ToolDetails').props.item.id).toBe('single');
  expect(findElement(opened, 'WorkDrawer')).toBeUndefined();
});
