const catalog = [
  { page: 'lounge', label: 'client.lounge.title' },
  { page: 'mailbox', label: 'client.mail.title' },
  { page: 'notes', label: 'client.notes.title' },
  { page: 'workbooks', label: 'client.workbooks.title' },
  { page: 'presentations', label: 'client.presentations.title' },
  { page: 'mind-map', label: 'client.mindMap.title' },
  { page: 'boards', label: 'client.boards.title' },
  { page: 'browser', label: 'client.configLabels.browser' },
  { page: 'port-mappings', label: 'client.portForwarding.portMapping' },
  { page: 'android-display', label: 'client.androidDisplay.title' },
  { page: 'ports', label: 'client.portManager.title' },
  { page: 'devices', label: 'client.app.devices' },
  { page: 'files', label: 'client.projectBrowser.browseFiles' },
  { page: 'ssh', label: 'client.discovery.ssh' },
  { page: 'totp', label: 'client.discovery.twoFactor' },
  { page: 'downloads', label: 'client.downloads.downloads' },
  { page: 'token-summary', label: 'client.chat.tokenSummary' },
] as const;

type Entry = typeof catalog[number];

const mobileFirst: readonly Entry['page'][] = ['lounge', 'downloads', 'totp'];
const mobileCatalog = [
  ...mobileFirst.flatMap(page => catalog.filter(entry => entry.page === page)),
  ...catalog.filter(entry => !mobileFirst.includes(entry.page)),
];

/** Hosts register supported destinations with their icons and select the list or card order. */
export function discoveryEntriesFor<Icons extends object>(icons: Icons, layout: 'desktop' | 'mobile' = 'desktop') {
  const entries: readonly Entry[] = layout === 'mobile' ? mobileCatalog : catalog;
  return entries.filter((entry): entry is Extract<Entry, { page: keyof Icons }> =>
    Object.prototype.hasOwnProperty.call(icons, entry.page));
}

// Older Web and Native releases consume a fixed list and cannot render new destinations.
export const discoveryEntries = catalog.filter(entry =>
  entry.page !== 'boards' && entry.page !== 'android-display' && entry.page !== 'presentations');
export type DiscoveryPage = typeof discoveryEntries[number]['page'];

export function isDiscoveryPage(page: string): page is Entry['page'] {
  return catalog.some(entry => entry.page === page);
}

export function primaryNavigationPage(page: string): string {
  return isDiscoveryPage(page) ? 'discover' : page;
}
