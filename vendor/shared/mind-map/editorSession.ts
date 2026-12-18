import { handleEditor, type EditorActions } from './bridge';
import { editorLabels, type MapTopic } from './model';
import type { MapController } from './controller';
import { MapFileSession, type FileHost } from './fileSession';

interface Appearance { dark: boolean; size: number; text: (key: string) => string }

/** Send a replacement document only for external updates. Echoing a local keypress would reset selection and undo. */
export function editorSession(controller: MapController, actions: Omit<EditorActions, 'ready'>,
  appearance: () => Appearance, fileHost?: FileHost) {
  let files: MapFileSession | undefined;
  let last: MapTopic | undefined;
  let editing = false;
  let started = false;
  function render() {
    const { dark, size, text } = appearance();
    const state = { ...controller.state, imagePreview: !!actions.viewImage,
      fileName: controller.file.name, library: !!controller.file.id,
      nodeLimit: controller.limits.mindMapNodeLimit, fileLimit: controller.fileLimit };
    actions.send({ type: 'render', dark, size, cloud: !!controller.options.exchange,
      fileExchange: files?.settings,
      labels: editorLabels(text, controller.limits), state,
      ...(!editing && last !== controller.tree && controller.editorDocument) });
    last = controller.tree;
  }
  function ready() {
    last = undefined;
    render();
  }
  function receive(message: unknown) {
    if (message && typeof message === 'object' && 'type' in message && message.type === 'ready') started = true;
    if (files?.receive(message)) return;
    editing = !!message && typeof message === 'object' && 'type' in message && message.type === 'edit';
    // Edits are committed synchronously. File IO and sync render independently after this handler returns.
    void handleEditor(controller, message, { ...actions, ready });
    editing = false;
  }
  function open() {
    files = fileHost && new MapFileSession(fileHost);
    const unsubscribe = controller.subscribe(render);
    render();
    if (started) files?.receive({ type: 'ready' });
    void controller.open();
    return () => {
      unsubscribe();
      files?.close();
      actions.voice.cancel();
      controller.close();
    };
  }
  return { open, receive, render };
}
