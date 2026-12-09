export const providerLabels = {
  qq: 'client.mail.qq', netease163: 'client.mail.netease163', netease126: 'client.mail.netease126',
  icloud: 'client.mail.icloud', gmail: 'client.mail.gmail', outlook: 'client.mail.outlook', other: 'client.mail.other',
} as const;
export type MailProvider = keyof typeof providerLabels;
export type MailAuthMethod = 'oauth' | 'appPassword';
export type MailProviderMethods = Partial<Record<MailProvider, MailAuthMethod[]>>;
const neteaseGuide = '/faqDetail.do?code=' +
  'd7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac286624f309a1a7089';
export const mailCredentialGuides: Partial<Record<MailProvider, string>> = {
  qq: 'https://service.mail.qq.com/detail/0/75',
  netease163: 'https://help.mail.163.com' + neteaseGuide,
  netease126: 'https://help.mail.126.com' + neteaseGuide,
  icloud: 'https://support.apple.com/102654',
  gmail: 'https://myaccount.google.com/apppasswords',
};
export const normalizeGmailAppPassword = (value: string) => value.trim().replace(/[ \u00a0\u202f]/g, '');
export const isValidGmailAppPassword = (value: string) => /^[a-zA-Z0-9]{16}$/.test(normalizeGmailAppPassword(value));

export const isOAuthProvider = (provider: MailProvider) => provider === 'gmail' || provider === 'outlook';
export const legacyMailMethod = (provider: MailProvider): MailAuthMethod =>
  isOAuthProvider(provider) ? 'oauth' : 'appPassword';

const isProvider = (value: unknown): value is MailProvider =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(providerLabels, value);
const supportedMethods: MailAuthMethod[] = ['oauth', 'appPassword'];

export function mailProviderCatalog(response: { providers: string[]; methods?: Record<string, unknown> }) {
  const legacy: MailProvider[] = response.providers.filter(isProvider).filter(id => id !== 'other');
  const methods = response.methods;
  const candidates = methods ? Object.keys(providerLabels).filter(isProvider) : [...new Set(legacy)];
  const providerMethods: MailProviderMethods = {};
  const providers: MailProvider[] = [];
  for (const id of candidates) {
    const fallback = legacy.includes(id) ? [legacyMailMethod(id)] : [];
    const listed = methods && Object.prototype.hasOwnProperty.call(methods, id) ? methods[id] : fallback;
    const supported = id === 'gmail' ? supportedMethods : [legacyMailMethod(id)];
    const available = supported.filter(method => Array.isArray(listed) && listed.includes(method));
    if (!available.length) continue;
    providers.push(id);
    providerMethods[id] = available;
  }
  return { providers, providerMethods };
}
