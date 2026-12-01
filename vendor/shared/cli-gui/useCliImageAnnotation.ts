import { useComposerImageAnnotations } from '../chat/ImageAnnotations';
import { useCliGui } from './context';

export function useCliImageAnnotation(enabled: boolean) {
  const { controller, state } = useCliGui()!;
  const { engine, selected, cwd } = state;
  useComposerImageAnnotations({
    scope: JSON.stringify([engine, selected?.id, selected?.cwd ?? cwd]),
    mode: 'relay',
    enabled: enabled && engine !== 'codex' && state.runtime[engine]?.status === 'ready'
      && !state.busy && !selected?.archived,
    add: controller.addAnnotatedImage,
    focus: () => {},
  });
}
