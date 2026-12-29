import { createContext, memo, useContext, type ReactNode } from 'react';
import { Image } from 'lucide-react';
import Markdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { ExternalWebsiteLink } from '../browser/ExternalWebsiteLink';
import { remarkWebLinks } from '../conversation/remarkWebLinks';
import { t, useLanguage } from '../localization/browserClient';
import { pageUrl } from '../provider-market/pageLink';
import styles from './webhooks.module.less';

export const PreviewLink = createContext<((url: string) => void) | undefined>(undefined);

// An image can itself be the label of a link. Only the outer destination is interactive.
const InsideLink = createContext(false);

function Website({ href, children }: { href?: string; children?: ReactNode }) {
  const linked = useContext(InsideLink);
  const preview = useContext(PreviewLink);
  if (!href || linked) return <>{children}</>;
  return <ExternalWebsiteLink href={href} title={href} onOpen={preview}>
    <InsideLink.Provider value>{children}</InsideLink.Provider>
  </ExternalWebsiteLink>;
}

// Opening a delivery must never fetch a tracking image or resolve a file on the viewing computer.
const components: Components = {
  a: Website,
  img: ({ src, alt }) => <Website href={src}>
    <Image size="1em" aria-hidden="true" /> {alt || t('client.chat.image')}
  </Website>,
  table: ({ children }) => <div className={styles.table} role="region" aria-label={t('client.chat.table')} tabIndex={0}>
    <table>{children}</table>
  </div>,
};

export const MessageBody = memo(function MessageBody({ text }: { text: string }) {
  useLanguage();
  return <div className={styles.message} tabIndex={0}>
    <Markdown remarkPlugins={[remarkGfm, remarkWebLinks, remarkBreaks]} components={components}
      urlTransform={url => /^https?:\/\//i.test(url) ? pageUrl(url)?.href : undefined}>
      {text}
    </Markdown>
  </div>;
});
