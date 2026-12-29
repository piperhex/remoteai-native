import { useEffect } from 'react';
import { subscribeDirectory } from '../realtime/topicStore';

interface DirectoryState {
  signedIn: boolean;
  refresh(): Promise<void>;
}

export function useReplicaRefresh(library: DirectoryState, active: boolean,
  directory: 'notes' | 'boards' | 'workbooks' | 'mind-maps') {
  useEffect(() => {
    if (!active) return;
    // Both library implementations queue exactly one follow-up if a push races an active sync.
    const stop = subscribeDirectory(directory, () => { if (library.signedIn) void library.refresh(); });
    void library.refresh();
    return stop;
  }, [library, active, directory]);
}
