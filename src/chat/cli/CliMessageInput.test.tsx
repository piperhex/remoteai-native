// @vitest-environment jsdom
import React, { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CliController } from '../../../vendor/shared/cli-gui/controller';
import { createCliFixture } from '../../../scripts/fixtures/cli-gui';
import { ComposerInput } from '../ComposerInput';
import { useChatDraft } from '../../../vendor/shared/remote-chat/client/useChatDraft';

const input = vi.hoisted(() => ({ value: '', change: (_text: string) => {} }));
vi.mock('../ComposerInput', () => {
  return { ComposerInput: function MockInput({ value, onChangeText }: {
    value: string; onChangeText: (text: string) => void;
  }) {
    input.value = value; input.change = onChangeText;
    return null;
  } };
});
let root: Root;
let controller: CliController;
let restore: (text: string) => void;
function Harness() {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const draft = useChatDraft({ threadId: state.origin?.id ?? 'draft:' + state.cwd, disabled: false, sending: false,
    selection: { model: state.model, effort: state.effort, access: 'read-only' }, send: async () => true });
  restore = text => draft.restore({ text, skills: [], images: [], attachments: [] });
  return <ComposerInput compact={false} value={draft.text} onChangeText={draft.setText} />;
}
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  controller = new CliController(createCliFixture().transport, () => 'native');
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Harness />));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

it('publishes rapid typing after TextInput records its native event and retains the latest text', async () => {
  await act(async () => {
    for (const text of ['C', 'Check', 'Check project']) input.change(text);
    expect(input.value).toBe('');
  });
  await act(async () => { controller.chooseEngine('claude'); await controller.refresh(); });
  expect(input.value).toBe('Check project');
  await act(async () => { controller.chooseEngine('gemini'); await controller.refresh(); });
  expect(input.value).toBe('Check project');
});

it('keeps the actual input value synchronized for restore, clear and subsequent typing', async () => {
  await act(async () => input.change('Typed'));
  act(() => restore('Restored draft'));
  expect(input.value).toBe('Restored draft');
  act(() => controller.patch({ busy: true }));
  expect(input.value).toBe('Restored draft');
  act(() => restore(''));
  expect(input.value).toBe('');
  await act(async () => input.change('Follow-up'));
  expect(input.value).toBe('Follow-up');
});

it('retains independent empty-project and project drafts alongside existing conversations', async () => {
  const session = createCliFixture().sessions[0];
  for (const cwd of ['', '/project-a', '/project-b']) {
    await act(async () => controller.newConversation(cwd));
    expect(input.value).toBe('');
    act(() => input.change('Draft ' + cwd));
  }
  await act(async () => { controller.open(session); await controller.refresh(); });
  act(() => input.change('Existing draft'));
  for (const cwd of ['/project-a', '', '/project-b']) {
    await act(async () => controller.newConversation(cwd));
    expect(input.value).toBe('Draft ' + cwd);
  }
  await act(async () => { controller.open(session); await controller.refresh(); });
  expect(input.value).toBe('Existing draft');
});

it('does not publish a queued edit after its conversation input unmounts', async () => {
  await act(async () => {
    input.change('Previous conversation');
    root.unmount();
  });
  expect(input.value).toBe('');
});
