import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import type { EditableResource } from '../../browser/discardResources';
import { WebsiteBrowserSurface } from './ManagedBrowserSurface';
import type { FilePreviewTarget } from './usePreviewHistory';
import './websitePreview.css';
export { fileResourceUrl } from '../resourceAddress';

export interface BrowserResource extends EditableResource {
  key: string;
  title: string;
  url: string;
  reloadOnReopen?: boolean;
  render: (props: BrowserSurfaceProps) => ReactNode;
  release?: () => void;
  page?: (url: string) => BrowserResource | undefined;
}

export const CurrentResource = createContext<EditableResource | null>(null);

export const BrowserResourcesContext = createContext<ReadonlyMap<string, BrowserResource>>(new Map());
export const RemoteBrowserResourceContext = createContext<((target: FilePreviewTarget) => BrowserResource) | null>(null);

/** File sessions belong to their tab, including while another page or file is visible. */
export function useBrowserResources() {
  const resources = useMemo(() => new Map<string, BrowserResource>(), []);
  const clear = useMemo(() => () => {
    resources.forEach(resource => resource.release?.()); resources.clear();
  }, [resources]);
  useEffect(() => clear, [clear]);
  return { resources, clear };
}

export function ResourceBrowserSurface(props: BrowserSurfaceProps) {
  const resource = useContext(BrowserResourcesContext).get(props.tab.id);
  if (!resource || !browserResourcePage(resource, props.tab.url)) return <WebsiteBrowserSurface {...props} />;
  return <CurrentResource.Provider value={resource}>
    <div className="website-resource-page"
      key={props.command?.action === 'reload' ? props.command.sequence : 0}>{resource.render(props)}</div>
  </CurrentResource.Provider>;
}

export function browserResourcePage(resource: BrowserResource | undefined, url: string) {
  return resource?.url === url ? resource : resource?.page?.(url);
}

export function fileResourceKey(target: { path: string; threadId: string | null; line?: number; column?: number }) {
  return JSON.stringify([target.threadId, target.path, target.line, target.column]);
}
