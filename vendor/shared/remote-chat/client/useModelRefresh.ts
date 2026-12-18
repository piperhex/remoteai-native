import { useRef, useState } from 'react';

/** Only the latest click can clear the busy indicator, even if an older RPC finishes later. */
export function useModelRefresh(request?: () => void | Promise<void>) {
  const latest = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (!request) return;
    const current = ++latest.current;
    setRefreshing(true);
    try { await request(); }
    finally { if (current === latest.current) setRefreshing(false); }
  };
  return { refresh, refreshing };
}
