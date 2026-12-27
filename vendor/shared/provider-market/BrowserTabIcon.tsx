import { Search, BookMarked, History, KeyRound, Puzzle } from 'lucide-react';
import type { BrowserTab } from './browserState';
import { BrowserWebsiteIcon } from '../browser/icons/BrowserWebsiteIcon';
import { ownsOptionsLocation } from '../browser/extensions/optionsPage';
import { IncognitoIcon } from '../browser/IncognitoIcon';
import { ExtensionIcon } from '../browser/extensions/ExtensionCard';

const dataPageIcons = { searchEngines: Search, bookmarks: BookMarked, history: History, passwords: KeyRound, extensions: Puzzle };

export function BrowserTabIcon({ tab, loading }: { tab: BrowserTab; loading: boolean }) {
  const DataIcon = tab.dataPage && dataPageIcons[tab.dataPage.kind];
  return <span className="pm-browser-tab-icon" aria-hidden="true" data-loading={loading}>
    {tab.incognito ? <IncognitoIcon size={14} /> : DataIcon ? <DataIcon size={14} /> : ownsOptionsLocation(tab.extensionOptions, tab.url)
      ? <ExtensionIcon icon={tab.extensionOptions?.icon} /> : tab.automationThread
      ? <svg className="pm-browser-controlled-icon" width={14} height={14} viewBox="0 0 32 32">
      <path d="M7 3v24l7-7 5 10 5-2-5-10h9L7 3Z" fill="white" stroke="#16a34a"
        strokeWidth={2.5} strokeLinejoin="round" />
    </svg> : <BrowserWebsiteIcon url={tab.url} size={14} />}
    {loading && <svg className="pm-browser-tab-ring" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="7" pathLength="100" />
    </svg>}
  </span>;
}
