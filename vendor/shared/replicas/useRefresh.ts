import { useEffect } from 'react';

interface DirectoryState {
  signedIn: boolean;
  syncing: boolean;
  fetching: boolean;
  refresh(): Promise<void>;
}

const interval = 30_000;

export function useReplicaRefresh(library: DirectoryState, active: boolean) {
  useEffect(() => {
    if (!active) return;
    void library.refresh();
    const timer = setInterval(() => {
      if (library.signedIn && !library.syncing && !library.fetching) void library.refresh();
    }, interval);
    return () => clearInterval(timer);
  }, [library, active]);
}
