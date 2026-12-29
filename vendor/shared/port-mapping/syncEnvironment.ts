export interface MappingSyncEnvironment {
  snapshot(): { online: boolean; foreground: boolean };
  subscribe(listener: () => void): () => void;
}

/** HTTP reachability is independent of whether a target computer's tunnel is connected. */
export const browserMappingEnvironment: MappingSyncEnvironment = {
  snapshot: () => ({ online: typeof navigator === 'undefined' || navigator.onLine !== false,
    foreground: typeof document === 'undefined' || document.visibilityState !== 'hidden' }),
  subscribe: listener => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
    window.addEventListener('online', listener);
    window.addEventListener('offline', listener);
    document.addEventListener('visibilitychange', listener);
    return () => {
      window.removeEventListener('online', listener);
      window.removeEventListener('offline', listener);
      document.removeEventListener('visibilitychange', listener);
    };
  },
};

/** A network or foreground transition can retry durable edits without polling for remote changes. */
export function watchMappingRecovery(environment: MappingSyncEnvironment, retry: () => void) {
  let previous = environment.snapshot();
  return environment.subscribe(() => {
    const next = environment.snapshot();
    const restored = next.online && (!previous.online || next.foreground && !previous.foreground);
    previous = next;
    if (restored) retry();
  });
}
