export interface AttachmentReference {
  kind: "file" | "folder" | "plugin" | "conversation" | "coze" | "ssh" | "computer";
  name: string;
  path: string;
  /** Draft presentation only. Permission and device identity are always resolved again by ID. */
  devicePlatform?: 'android';
  /** Uploaded file bytes; materialized on the target computer before sending. */
  data?: string;
  /** Only selected Discover uploads have a source. Ordinary files never acquire one by extension. */
  discovery?: import('./discoveryDocument').DiscoveryReference;
}
export const MAX_ATTACHMENTS = 32;

export function submittedAttachment(item: AttachmentReference): AttachmentReference {
  if (item.kind !== 'computer' || !item.devicePlatform) return item;
  return { kind: 'computer', name: item.name, path: item.path };
}

/** Reselecting a chat message replaces its earlier permission, even when its display name changes. */
export function attachmentKey(item: AttachmentReference): string {
  if (item.discovery?.module === 'lounge') return 'lounge:' + item.discovery.id;
  return item.data === undefined ? item.path : `upload:${item.name}`;
}

export interface ComposerPlugin {
  id: string;
  name: string;
  installed: boolean;
  enabled: boolean;
  iconUrl?: string;
  interface?: { displayName?: string | null; shortDescription?: string | null;
    composerIconUrl?: string | null; logoUrl?: string | null };
}
export interface PluginsResponse {
  marketplaces: { plugins: ComposerPlugin[] }[];
  marketplaceLoadErrors: unknown[];
}
