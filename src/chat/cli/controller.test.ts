import { afterEach, expect, it, vi } from 'vitest';
import { CliController } from '../../../vendor/shared/cli-gui/controller';
import { cliMessageSelection, cliPickerModels, proxyCliModels } from '../../../vendor/shared/cli-gui/modelSelection';
import { cliSidebarThread } from '../../../vendor/shared/cli-gui/useCliSidebar';
import { cliThread } from '../../../vendor/shared/cli-gui/presentation';
import { createCliFixture } from '../../../scripts/fixtures/cli-gui';

const host = { create: vi.fn(), send: vi.fn() };
afterEach(() => vi.useRealTimers());

it('routes creation, messages, approvals, history and archive through the selected CLI with a native ID', async () => {
  const fixture = createCliFixture();
  const controller = new CliController(fixture.transport, () => 'expo-uuid');
  await controller.refresh();
  controller.chooseEngine('claude');
  await controller.loadCatalog();
  expect(await controller.submit({ text: '检查项目', access: 'read-only' }, host)).toBe(true);
  expect(fixture.calls).toContainEqual({ engine: 'claude', action: 'send', id: 'created-2',
    text: '检查项目', messageId: 'expo-uuid', model: 'model-a', effort: 'high' });
  controller.chooseEngine('gemini');
  expect(controller.getSnapshot().engine).toBe('claude');
  await controller.act({ engine: 'claude', action: 'approve', id: 'created-2',
    permissionId: 'permission', actionId: 'allow-exact' });
  fixture.sessions.find(session => session.id === 'created-2')!.status = 'running';
  await controller.refresh();
  await controller.act({ engine: 'claude', action: 'stop', id: 'created-2' });
  expect(controller.getSnapshot().selected?.status).toBe('idle');
  await controller.loadOlder();
  expect(cliThread(controller.getSnapshot().history)?.turns?.[0].items[0].text).toBe('更早的项目讨论。');
  await controller.act({ engine: 'claude', action: 'archive', id: 'created-2' });
  expect(controller.getSnapshot().selected).toBeNull();
  controller.filter(true); await controller.refresh();
  await expect.poll(() => controller.getSnapshot().sessions.map(cliSidebarThread)).toEqual([
    expect.objectContaining({ id: 'cli:claude:created-2' }),
  ]);
});

it('keeps managed version IDs and permitted efforts through the native model catalog', () => {
  const models = [
    { id: 'gemini-4-hydrogen', levels: ['low', 'medium', 'high', 'xhigh'] },
    { id: 'gemini-4-hydrogen-sonar', levels: ['medium', 'high', 'xhigh'] },
    { id: 'gemini-4-hydrogen-tiered', levels: ['high', 'xhigh'] },
  ].map(({ id, levels }) => ({
    id, label: id, isDefault: false, antigravity: true, effortSuffix: true, defaultEffort: 'high',
    efforts: levels.map(level => ({ id: level, label: level })),
  }));
  const catalog = { status: 'ready' as const, models: proxyCliModels(cliPickerModels(models)), modes: [] };
  expect(catalog.models).toEqual(models);
  for (const { id: model, efforts } of models) {
    for (const { id: effort } of efforts) {
      expect(cliMessageSelection({ catalog, model, effort })).toEqual({ model, effort });
      expect(cliMessageSelection({ catalog, model: model + '-' + effort, effort: '' })).toEqual({ model, effort });
    }
  }
  expect(() => cliMessageSelection({ catalog, model: models[2].id, effort: 'low' }))
    .toThrow('client.chat.effortUnavailableForAccount');
});

it('refuses unavailable models after switching accounts', async () => {
  const fixture = createCliFixture();
  const controller = new CliController(fixture.transport, () => 'native-id');
  const stop = controller.start();
  await controller.refresh();
  controller.chooseEngine('claude'); await controller.loadCatalog();
  controller.chooseEngine('gemini'); await controller.loadCatalog();
  controller.chooseEngine('claude'); await controller.loadCatalog();
  controller.patch({ model: 'removed-model' });
  expect(await controller.submit({ text: 'Check', access: 'read-only' }, host)).toBe(false);
  expect(fixture.calls.some(call => call.action === 'create')).toBe(false);
  await fixture.accounts.select({ kind: 'provider', id: 'team', engine: 'claude' });
  await controller.loadCatalog();
  expect(controller.getSnapshot().model).toBe('team-model');
  stop();
});

it('stops refreshing after the native view becomes inactive and resumes its selected session', async () => {
  vi.useFakeTimers();
  const fixture = createCliFixture();
  const controller = new CliController(fixture.transport, () => 'native-id');
  const stop = controller.start(); await controller.refresh();
  controller.open(fixture.sessions[1]); await controller.refresh();
  stop(); await vi.runAllTimersAsync();
  const count = fixture.calls.length;
  fixture.notify(); await vi.advanceTimersByTimeAsync(10_000);
  expect(fixture.calls).toHaveLength(count);
  const resume = controller.start(); await controller.refresh();
  expect(controller.getSnapshot().selected?.id).toBe('gemini-history');
  resume();
});
