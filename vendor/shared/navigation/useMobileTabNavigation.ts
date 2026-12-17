import { useCallback, useLayoutEffect, useState } from 'react';
import { isDiscoveryPage } from './discovery';
import type { PrimaryPage } from './pageSwipe';

export type MobileTab = PrimaryPage | 'browser';

/** Only a tab switch suspends a tool. Back buttons and direct links keep their own destinations. */
export function useMobileTabNavigation<Page extends string>(
  page: Page, scope: string | undefined, navigate: (page: Page) => void,
) {
  const [suspended, setSuspended] = useState<Page>();
  // Browser has its own tab on phones, even though it also belongs to the desktop tool catalog.
  const inDiscover = page === 'discover' || (page !== 'browser' && isDiscoveryPage(page));
  useLayoutEffect(() => { setSuspended(undefined); }, [scope]);
  useLayoutEffect(() => {
    if (inDiscover) setSuspended(undefined);
  }, [inDiscover]);

  const selectTab = useCallback((tab: Page & MobileTab) => {
    if (scope && inDiscover && page !== 'discover' && tab !== 'discover') setSuspended(page);
    navigate(tab === 'discover' && !inDiscover && suspended ? suspended : tab);
  }, [inDiscover, navigate, page, scope, suspended]);
  return { selectTab, suspended };
}
