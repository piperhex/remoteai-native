/** Recording stays on the viewing device; adapters choose the transcription host. */
export interface DictationClient {
  prepare: () => Promise<{ sessionId: string }>;
  transcribe: (sessionId: string, audio: Blob) => Promise<{ text: string }>;
  cancel: (sessionId: string) => Promise<void>;
  subscribeAccountChange: (changed: () => void) => (() => void) | Promise<() => void>;
}

export function appendTranscript(draft: string, text: string): string {
  const transcript = text.trim();
  if (!transcript) return draft;
  return draft + (draft && !/\s$/.test(draft) ? '\n' : '') + transcript;
}
