import { useEffect, useRef } from 'react';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import { pageUrl } from '../../provider-market/pageLink';
import { BrowserClientContext } from '../../file-preview/workspace/browserClient';
import { ownsOptionsLocation, type ExtensionOptionsPage } from './optionsPage';
import { PanelSurface } from './PanelSurface';
import { usePanelTransport } from './usePanelTransport';

interface Props {
  page: ExtensionOptionsPage; url: string; active: boolean; t: BrowserSurfaceProps['t'];
  command: BrowserSurfaceProps['command']; onNavigate: (url: string, title?: string) => void;
  onPopup: (url: string) => void;
}

export function ExtensionOptionsSurface(props: Props) {
  return <BrowserClientContext.Provider value={props.page.client}><OptionsDocument {...props} /></BrowserClientContext.Provider>;
}

function OptionsDocument({ page, url, active, t, command, onNavigate, onPopup }: Props) {
  const transport = usePanelTransport(page.id, { optionsUrl: url }, event => {
    if (event.type === 'extensionOptionsLocation' && ownsOptionsLocation(page, event.url)) onNavigate(event.url, event.title);
    if (event.type === 'extensionOptionsLink' && active && pageUrl(event.url)) onPopup(event.url);
  });
  const lastCommand = useRef(command?.sequence);
  useEffect(() => {
    if (!command || !transport.ready || command.sequence === lastCommand.current) return;
    lastCommand.current = command.sequence;
    if (command.action === 'reload') transport.send({ action: 'reload' });
  }, [command, transport.ready]);
  return <PanelSurface transport={transport} active={active} title={page.name} t={t} extensionDocument />;
}
