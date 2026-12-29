import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { message } from 'antd';
import { isHostedWebApp } from '../platform/localBackend';
import { openExternalUrl } from '../platform/openExternalUrl';
import { uiText } from '../localization/uiText';

function reportLinkFailure() {
  void message.error({ content: uiText('client.conversation.couldNotOpenTheLinkPleaseTryAgainShortly'),
    style: { maxWidth: 400, marginInline: 'auto' } });
}

export async function openExternalWebsite(url: string): Promise<void> {
  try { await openExternalUrl(url); }
  catch { reportLinkFailure(); }
}

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick' | 'onAuxClick' | 'onKeyDown'> & {
  href?: string;
  onOpen?: (url: string) => void | Promise<void>;
};

/** Hosted links have no navigable URL, including in the browser's native link context menu. */
export function ExternalWebsiteLink({ href, onOpen, title, children, ...props }: Props) {
  const open = async () => {
    if (!href) return;
    if (!onOpen) { await openExternalWebsite(href); return; }
    try { await onOpen(href); }
    catch { reportLinkFailure(); }
  };
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isHostedWebApp && !onOpen) return;
    event.preventDefault(); void open();
  };
  return <a target="_blank" rel="noopener noreferrer" {...props}
    href={isHostedWebApp ? undefined : href} role={isHostedWebApp ? 'link' : props.role}
    tabIndex={isHostedWebApp ? 0 : props.tabIndex}
    title={isHostedWebApp ? uiText('client.terminal.openOnHostBrowser') : title}
    onClick={click} onAuxClick={event => { if (event.button === 1) click(event); }}
    onKeyDown={event => {
      if (isHostedWebApp && event.key === 'Enter') { event.preventDefault(); event.currentTarget.click(); }
    }}>{children}</a>;
}
