export const discoveryEntries = [
  { page: 'lounge', label: 'client.lounge.title' },
  { page: 'mailbox', label: 'client.mail.title' },
  { page: 'notes', label: 'client.notes.title' },
  { page: 'workbooks', label: 'client.workbooks.title' },
  { page: 'mind-map', label: 'client.mindMap.title' },
  { page: 'browser', label: 'client.configLabels.browser' },
  { page: 'port-mappings', label: 'client.portForwarding.portMapping' },
  { page: 'ports', label: 'client.portManager.title' },
  { page: 'devices', label: 'client.app.devices' },
  { page: 'files', label: 'client.projectBrowser.browseFiles' },
  { page: 'ssh', label: 'client.discovery.ssh' },
  { page: 'totp', label: 'client.discovery.twoFactor' },
  { page: 'downloads', label: 'client.downloads.downloads' },
  { page: 'token-summary', label: 'client.chat.tokenSummary' },
] as const;

export type DiscoveryPage = typeof discoveryEntries[number]['page'];

export function isDiscoveryPage(page: string): page is DiscoveryPage {
  return discoveryEntries.some(entry => entry.page === page);
}

export function primaryNavigationPage(page: string): string {
  return isDiscoveryPage(page) ? 'discover' : page;
}
