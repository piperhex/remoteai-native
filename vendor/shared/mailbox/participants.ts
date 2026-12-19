import { displayText as t } from '../localization/messages';
import type { MailRecipient, MailSummary } from './client';
import { mailIdentity, mailSender } from './presentation';

type Envelope = Pick<MailSummary, 'from' | 'to' | 'cc'>;
type Field = 'from' | 'to' | 'cc';
const labels = { from: 'client.mail.from', to: 'client.mail.to', cc: 'client.mail.cc' } as const;
const VISIBLE_ADDRESSES = 2;

function summaryField(field: Field, person: ReturnType<typeof mailIdentity>, count = 1) {
  const { name, address } = person;
  // Numeric handles often repeat the local part of a QQ email address.
  const display = /^\d+$/.test(name) && address.startsWith(name + '@') ? address : name;
  const title = address && display !== address ? display + ' <' + address + '>' : display;
  return {
    ...person, field, label: t(labels[field]), name: display || t('client.mail.addressMissing'),
    title, extra: Math.max(0, count - 1),
  };
}

// Keep the account that received a copy separate from the addresses disclosed by the author.
export function mailRowParticipants(item: Envelope, sent: boolean) {
  const sender = summaryField('from', mailSender(item.from));
  const field = !item.to?.length && item.cc?.length ? 'cc' : 'to';
  const addresses = item[field] ?? [];
  const first = addresses[0];
  const recipient = summaryField(field, mailIdentity(first?.name ?? '', first?.email ?? ''), addresses.length);
  return sent ? { primary: recipient, secondary: sender } : { primary: sender, secondary: recipient };
}

function addressField(field: Field, addresses: MailRecipient[]) {
  const count = addresses.length - VISIBLE_ADDRESSES;
  const people = addresses.map(({ name, email }) => {
    const displayName = name?.trim() || email;
    return { name: displayName, email: displayName === email ? '' : email };
  });
  if (!people.length) people.push({ name: t('client.mail.addressMissing'), email: '' });
  return {
    field, label: t(labels[field]), people,
    visible: VISIBLE_ADDRESSES, more: count > 0 ? t('client.mail.moreAddresses', { count }) : '',
    less: count > 0 ? t('client.mail.fewerAddresses') : '',
  };
}

export type MailAddressField = ReturnType<typeof addressField>;

export function mailReaderParticipants(item: Envelope) {
  const sender = mailSender(item.from);
  const addresses = sender.name ? [{ name: sender.name, email: sender.address }] : [];
  const fields = [addressField('from', addresses), addressField('to', item.to ?? [])];
  if (item.cc?.length) fields.push(addressField('cc', item.cc));
  return { sender, fields };
}
