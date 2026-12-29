const catalog = [
  { page: 'lounge', label: 'client.lounge.title' },
  { page: 'mailbox', label: 'client.mail.title' },
  { page: 'webhooks', label: 'client.webhooks.title' },
  { page: 'notes', label: 'client.notes.title' },
  { page: 'workbooks', label: 'client.workbooks.title' },
  { page: 'presentations', label: 'client.presentations.title' },
  { page: 'mind-map', label: 'client.mindMap.title' },
  { page: 'boards', label: 'client.boards.title' },
  { page: 'browser', label: 'client.configLabels.browser' },
  { page: 'port-mappings', label: 'client.portForwarding.portMapping' },
  { page: 'tablet-display', label: 'client.tabletDisplay.title' },
  { page: 'android-display', label: 'client.discovery.connectPhone' },
  { page: 'ports', label: 'client.portManager.title' },
  { page: 'devices', label: 'client.app.devices' },
  { page: 'files', label: 'client.projectBrowser.browseFiles' },
  { page: 'ssh', label: 'client.discovery.ssh' },
  { page: 'totp', label: 'client.discovery.twoFactor' },
  { page: 'downloads', label: 'client.downloads.downloads' },
  { page: 'token-summary', label: 'client.chat.tokenSummary' },
] as const;

// Keep the phone grid in reading order and append other supported tools from the catalog.
const mobileFirst: readonly (typeof catalog)[number]['page'][] = [
  'lounge', 'downloads',
  'totp', 'mailbox',
  'notes', 'workbooks',
  'mind-map', 'boards',
  'port-mappings', 'ports',
  'devices', 'files',
];
const mobileCatalog = [
  ...mobileFirst.flatMap(page => catalog.filter(entry => entry.page === page)),
  ...catalog.filter(entry => entry.page !== 'tablet-display' && !mobileFirst.includes(entry.page)),
].map(entry => {
  if (entry.page === 'presentations') return { ...entry, label: 'client.discovery.ppt' as const };
  if (entry.page === 'devices') return { ...entry, label: 'client.discovery.devicesAndRemoteDesktop' as const };
  return entry;
});

type Entry = typeof catalog[number] | typeof mobileCatalog[number];

/** Let a compact device label wrap after "&" without splitting either phrase when it fits. */
export function deviceLabelParts(label: string): string[] {
  const pair = /^([^&\s]+&)([^&\s]+)$/.exec(label);
  return pair ? pair.slice(1) : [label];
}

/** Hosts register supported destinations with their icons and select the list or card order. */
export function discoveryEntriesFor<Icons extends object>(icons: Icons, layout: 'desktop' | 'mobile' = 'desktop') {
  const entries: readonly Entry[] = layout === 'mobile' ? mobileCatalog : catalog;
  return entries.filter((entry): entry is Extract<Entry, { page: keyof Icons }> =>
    Object.prototype.hasOwnProperty.call(icons, entry.page));
}

// Older Web and Native releases consume a fixed list and cannot render new destinations.
export const discoveryEntries = catalog.filter(entry =>
  entry.page !== 'boards' && entry.page !== 'android-display' && entry.page !== 'presentations'
  && entry.page !== 'webhooks' && entry.page !== 'tablet-display');
export type DiscoveryPage = typeof discoveryEntries[number]['page'];

export function isDiscoveryPage(page: string): page is Entry['page'] {
  return catalog.some(entry => entry.page === page);
}

export function primaryNavigationPage(page: string): string {
  return isDiscoveryPage(page) ? 'discover' : page;
}
