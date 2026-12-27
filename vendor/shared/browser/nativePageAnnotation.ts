import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { randomUUID } from '../crypto/randomUUID';

interface Registration { id: string; kind: 'provider' | 'conversation'; label: string; enabled: boolean;
  selectionLabel?: string; searchLabel: string[]; referenceLabel?: string; canReference?: boolean }
interface Selection { label: string; token: string; action?: 'reference' | 'annotate' | 'close' | 'selection' | 'search'; text?: string }
let pending: Promise<unknown> = Promise.resolve();

function update(request: Registration & { token: string }, remove = false) {
  const { id, kind, token, ...binding } = request;
  // Serialize registrations and cleanup across React remounts, without blocking the native UI.
  pending = pending.catch(() => {}).then(() => invoke('browser_annotation_menu', {
    request: { id, kind, token, binding: remove ? null : { token, ...binding } },
  }));
  return pending;
}

export function registerPageAnnotation(options: Registration, capture: (action?: Selection['action'], text?: string) => void) {
  const request = { ...options, token: randomUUID() };
  const label = `${options.kind}-browser-${options.id}`;
  let disposed = false;
  const listener = listen<Selection>('browser-annotation-requested', event => {
    if (disposed || event.payload.label !== label || event.payload.token !== request.token) return;
    const { action, text } = event.payload;
    const reference = action === 'reference' || action === 'selection';
    if (action === 'close' || action === 'search' || (reference ? options.canReference : options.enabled)) capture(action, text);
  });
  const registered = listener.then(() => { if (!disposed) return update(request); });
  void registered.catch(error => console.error('Browser annotation menu unavailable', error));
  return () => {
    if (disposed) return;
    disposed = true;
    void listener.then(stop => stop()).catch(() => {}); // Registration failure was reported above.
    void registered.then(() => update(request, true)).catch(error => {
      console.debug('Browser annotation menu cleanup unavailable', error);
    });
  };
}
