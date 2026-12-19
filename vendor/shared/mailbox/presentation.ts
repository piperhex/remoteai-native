import type { MailProvider } from './client';

export const mailTones = {
  mint:   { light: ['#dff2e9', '#245f4c'], dark: ['#1c3d32', '#a6ddc3'] },
  blue:   { light: ['#e6efff', '#31578a'], dark: ['#24364d', '#b1d0fa'] },
  violet: { light: ['#efebff', '#5c4b88'], dark: ['#393047', '#d9c4fc'] },
  amber:  { light: ['#fbefd9', '#805322'], dark: ['#423423', '#f0d09e'] },
  rose:   { light: ['#fbe8e8', '#8b424b'], dark: ['#492e34', '#f0bdc5'] },
} as const;
export type MailTone = keyof typeof mailTones;
export const providerMarks = {
  qq: { initial: 'Q', tone: 'amber' },
  netease163: { initial: '163', tone: 'rose' },
  netease126: { initial: '126', tone: 'violet' },
  icloud: { initial: 'iC', tone: 'blue' },
  gmail: { initial: 'M', tone: 'rose' },
  outlook: { initial: 'O', tone: 'blue' },
  other: { initial: '@', tone: 'mint' },
} as const satisfies Record<MailProvider, { initial: string; tone: MailTone }>;
const tones = Object.keys(mailTones) as MailTone[];

const dateFormats = {
  time: { hour: '2-digit', minute: '2-digit' },
  monthDay: { month: 'short', day: 'numeric' },
  yearMonthDay: { year: 'numeric', month: 'short', day: 'numeric' },
  full: { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
} satisfies Record<string, Intl.DateTimeFormatOptions>;
const formatters = new Map<string, Intl.DateTimeFormat>();

function compactDateFormat(date: Date, today: Date): keyof typeof dateFormats {
  if (date.getFullYear() !== today.getFullYear()) return 'yearMonthDay';
  if (date.getMonth() === today.getMonth() && date.getDate() === today.getDate()) return 'time';
  return 'monthDay';
}

export function formatMailDate(value: string, locale: string, view: 'compact' | 'full', today = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const format = view === 'full' ? 'full' : compactDateFormat(date, today);
  const key = locale + '/' + format;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, dateFormats[format]);
    formatters.set(key, formatter);
  }
  return formatter.format(date);
}

export function mailSender(from: string) {
  const value = from.trim();
  const parts = /^(.*?)\s*<([^<>]+)>\s*$/.exec(value);
  const address = parts?.[2]?.trim() || (value.includes('@') ? value : '');
  const writtenName = (parts?.[1] ?? value).trim().replace(/^"(.*)"$/, '$1').replace(/\\(["\\])/g, '$1');
  return mailIdentity(writtenName, address);
}

export function mailIdentity(displayName: string, address: string) {
  const name = displayName.trim() || address;
  const seed = address || name;
  const hash = Array.from(seed).reduce((total, ch) => (total * 31 + (ch.codePointAt(0) ?? 0)) >>> 0, 0);
  const initial = name.match(/[\p{L}\p{N}]/u)?.[0] ?? Array.from(name)[0] ?? '';
  return { name, address, initial: initial.toLocaleUpperCase(), tone: tones[hash % tones.length] };
}
