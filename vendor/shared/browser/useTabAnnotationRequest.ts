import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useImageAnnotationTarget } from '../chat/ImageAnnotations';

const noSubscription = () => () => {};
type Capture = () => void;
export type TabAnnotationRequest = (capture: Capture) => void;

/** A tab can be restored asynchronously. Bind the request to both the chosen tab and its chat draft. */
export function useTabAnnotationRequest(visibleId: string | undefined, select: (id: string) => void,
  purpose: 'annotation' | 'reference' = 'annotation') {
  const target = useImageAnnotationTarget();
  const receiver = useSyncExternalStore(target?.subscribe ?? noSubscription, () => target?.current);
  const [pending, setPending] = useState<{ id: string; receiver: NonNullable<typeof receiver> }>();
  const matches = !!pending && pending.id === visibleId && pending.receiver === receiver;
  useLayoutEffect(() => { if (pending && !matches) setPending(undefined); }, [pending, matches]);
  const consume = useCallback((capture: Capture) => {
    setPending(undefined);
    if (pending && target?.current === pending.receiver) capture();
  }, [pending, target]);
  return {
    annotate: !receiver || (purpose === 'reference' && !receiver.browser) ? undefined : ((id: string) => { setPending({ id, receiver }); select(id); }),
    request: matches ? consume : undefined,
  };
}

export function useCaptureSelectedTab(request: TabAnnotationRequest | undefined, ready: boolean, capture: Capture) {
  const latest = useRef(capture);
  useLayoutEffect(() => { latest.current = capture; });
  useLayoutEffect(() => {
    if (!request || !ready) return;
    // Give the restored page one paint at full size before the editor takes its screenshot.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => request(latest.current)); });
    return () => cancelAnimationFrame(frame);
  }, [request, ready]);
}
