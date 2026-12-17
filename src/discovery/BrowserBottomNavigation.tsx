import type { PrimaryPage } from '../../vendor/shared/navigation/pageSwipe';
import { useNativeBrowser } from '../browser/context';
import { BottomNavigation, type BottomNavigationProps } from './BottomNavigation';

type Props = Omit<BottomNavigationProps, 'onChange'> & {
  onChange: (page: PrimaryPage) => void;
};

export const showsBottomNavigation = (page: string) => !['token-summary', 'downloads', 'lounge'].includes(page);

/** Keep application navigation outside the retained browser surfaces. */
export function BrowserBottomNavigation({ activePage, onChange, ...props }: Props) {
  const browser = useNativeBrowser();
  if (!browser.visible && !showsBottomNavigation(activePage)) return null;
  return <BottomNavigation {...props} activePage={browser.visible ? 'browser' : activePage} onChange={page => {
    if (page === 'browser') browser.open();
    else { browser.close(); onChange(page); }
  }} />;
}
