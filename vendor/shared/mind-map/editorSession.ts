import { handleEditor, type EditorActions } from './bridge';
import { editorLabels, type MapTopic } from './model';
import type { MapController } from './controller';

interface Appearance { dark: boolean; size: number; text: (key: string) => string }

/** Send a replacement document only for external updates. Echoing a local keypress would reset selection and undo. */
export function editorSession(controller: MapController, actions: Omit<EditorActions, 'ready'>,
  appearance: () => Appearance) {
  let last: MapTopic | undefined;
  let editing = false;
  function render() {
    const { dark, size, text } = appearance();
    const state = { ...controller.state, imagePreview: !!actions.viewImage,
      fileName: controller.file.name, library: !!controller.file.id,
      nodeLimit: controller.limits.mindMapNodeLimit, fileLimit: controller.fileLimit };
    actions.send({ type: 'render', dark, size, cloud: !!controller.options.exchange,
      labels: editorLabels(text, controller.limits), state,
      ...(!editing && last !== controller.tree && controller.editorDocument) });
    last = controller.tree;
  }
  function ready() {
    last = undefined;
    render();
  }
  function receive(message: unknown) {
    editing = !!message && typeof message === 'object' && 'type' in message && message.type === 'edit';
    // Edits are committed synchronously. File IO and sync render independently after this handler returns.
    void handleEditor(controller, message, { ...actions, ready });
    editing = false;
  }
  function open() {
    const unsubscribe = controller.subscribe(render);
    render();
    void controller.open();
    return () => {
      unsubscribe();
      actions.voice.cancel();
      controller.close();
    };
  }
  return { open, receive, render };
}
