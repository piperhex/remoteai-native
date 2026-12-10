import type { LocatedMailMessage } from '../../vendor/shared/mailbox/client';
import { useNativeBrowser } from '../browser/context';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import { downloadMailAttachment } from './attachments';
import { MailRichContent } from './MailRichContent';
import { MailtoTab } from './MailtoTab';

export function ReadMail({ item, source, reply, session }: {
  item: LocatedMailMessage; source?: string; reply: () => void; session: AuthSession;
}) {
  const browser = useNativeBrowser();
  const openLink = (url: string) => {
    if (url.startsWith('mailto:')) {
      browser.openResource({ url, title: t('client.mail.compose'),
        render: () => <MailtoTab session={session} url={url} /> });
    } else browser.openTab(url);
  };
  return <MailRichContent key={item.key} reader={{ item, source, reply, openLink,
    download: file => downloadMailAttachment(session, item, file) }} />;
}
