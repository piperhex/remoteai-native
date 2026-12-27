import { uiText } from "../localization/uiText";
import { useContext, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { isHostedWebApp } from '../platform/localBackend';
import { FileMenu } from "./FileMenu";
import { parseFileReference } from "./fileReference";
import { WebsiteIcon } from "./WebsiteIcon";
import { MessageImage } from "./MessageImage";
import { localImageSource } from "./imageSources";
import { DetailsContext } from "./detailsContext";
import { WebsiteLinkMenu, openWebsiteInBrowser } from "./WebsiteLinkMenu";
import { FileEnvironmentContext } from './fileEnvironment';
import { remoteDevelopmentUrl } from '../terminal/links';

export { isFileReference } from "./fileReference";

function isWebsiteUrl(href: string | undefined): href is string {
  if (!href || !/^https?:\/\//i.test(href)) return false;
  try { return Boolean(new URL(href).hostname); } catch { return false; }
}

export function MessageLink({ href, children }: { href?: string; children?: ReactNode }) {
  const panel = useContext(DetailsContext);
  const environment = useContext(FileEnvironmentContext);
  const openBrowser = () => openWebsiteInBrowser(href ?? '', environment?.resolveWebsite);
  if (href && localImageSource(href)) return <MessageImage src={href}
    alt={typeof children === "string" ? children : uiText("client.chat.image")} />;
  const file = href ? parseFileReference(href) : undefined;
  if (file) return <FileMenu {...file} preview>{children}</FileMenu>;
  if (!isWebsiteUrl(href)) return <span>{children}</span>;
  return <WebsiteLinkMenu href={href}><a href={isHostedWebApp ? undefined : href}
    role={isHostedWebApp ? 'link' : undefined} tabIndex={isHostedWebApp ? 0 : undefined}
    target={isHostedWebApp ? undefined : '_blank'} rel="noopener noreferrer"
    onKeyDown={event => {
      if (!isHostedWebApp || event.key !== 'Enter') return;
      event.preventDefault();
      event.currentTarget.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey }));
    }}
    onAuxClick={(event) => {
      if ((!isTauri() && !environment && !isHostedWebApp) || event.button !== 1) return;
      event.preventDefault(); void openBrowser();
    }} onClick={(event) => {
    if (panel && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault(); panel.openWebsite(href); return;
    }
    // Explicit browser shortcuts and contexts without a details sidebar retain their original behavior.
    if (!isTauri() && !environment && !isHostedWebApp) return;
    event.preventDefault();
    void openBrowser();
  }}>{!(environment && remoteDevelopmentUrl(href)) && <WebsiteIcon key={href} href={href} />}
    {children}</a></WebsiteLinkMenu>;
}
