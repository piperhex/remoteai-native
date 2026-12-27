import { useRef, useState, type SetStateAction } from 'react';
import { sendError } from './contacts';
import type { LoungeDraft } from './types';

interface FailedMessage { message: LoungeDraft; error: string }
export interface ComposerDraft extends LoungeDraft {
  pending?: LoungeDraft;
  failures?: FailedMessage[];
  error?: string;
}
export interface ComposerDraftState { draft: ComposerDraft; change: (draft: SetStateAction<ComposerDraft>) => void }

function finish(current: ComposerDraft, submitted: ComposerDraft, error?: string): ComposerDraft {
  const message = submitted.pending;
  if (!message || current.pending !== message) return current;
  const { pending, ...next } = current;
  if (!error) return next;
  // Only restore an untouched editor. A composition or a newly selected quote belongs to the next message.
  if (current === submitted && !current.text && !current.images.length && !current.reply) {
    return { ...next, ...message, error };
  }
  return { ...next, failures: [{ message, error }, ...(current.failures ?? [])] };
}

/** Keep asynchronous image preparation and sends scoped to the composer that started them. */
export function useComposerDraft(external?: ComposerDraftState) {
  const [local, setLocal] = useState<ComposerDraft>({ text: '', images: [] });
  const draft = external?.draft ?? local;
  const change = external?.change ?? setLocal;
  const consumed = useRef(new WeakSet<ComposerDraft>());
  const setText = (value: SetStateAction<string>) => change(current => ({ ...current, error: undefined,
    text: typeof value === 'function' ? value(current.text) : value }));
  const setImages = (value: SetStateAction<string[]>) => change(current => ({ ...current, error: undefined,
    images: typeof value === 'function' ? value(current.images) : value }));
  const failed = draft.failures?.[0];
  const dismiss = () => change(current => ({
    ...current, failures: current.failures?.filter(item => item !== failed),
  }));
  const submit = async (send: (message: LoungeDraft) => Promise<void>, retry = false, reply = draft.reply) => {
    if (draft.pending || consumed.current.has(draft)) return false;
    const message = retry ? failed?.message : { text: draft.text, images: draft.images, reply };
    if (!message || !message.text.trim() && !message.images.length) return false;
    // A fast completion can precede React's next render. Never submit the same editor snapshot twice.
    consumed.current.add(draft);
    const submitted: ComposerDraft = retry
      ? { ...draft, failures: draft.failures?.slice(1), pending: message }
      : { text: '', images: [], failures: draft.failures, pending: message };
    change(submitted);
    try {
      await send(message);
      change(current => finish(current, submitted));
      return true;
    } catch (failure) {
      change(current => finish(current, submitted, sendError(failure)));
      return false;
    }
  };
  return { text: draft.text, images: draft.images, setText, setImages, submit,
    busy: !!draft.pending, error: draft.error ?? failed?.error, failed: failed?.message, dismiss };
}
