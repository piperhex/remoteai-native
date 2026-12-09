import assert from 'node:assert/strict';

const presetProviders = ['qq', 'netease163', 'netease126', 'icloud', 'gmail', 'outlook'];
export const gmailAddress = 'review@example.test';
export const customAddress = 'team@example.test';
const neteaseHelp = '/faqDetail.do?code=' +
  'd7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac286624f309a1a7089';
export const credentialGuides = {
  qq: 'https://service.mail.qq.com/detail/0/75',
  netease163: 'https://help.mail.163.com' + neteaseHelp, netease126: 'https://help.mail.126.com' + neteaseHelp,
  icloud: 'https://support.apple.com/102654', gmail: 'https://myaccount.google.com/apppasswords',
};
export const googleGrant = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=mailbox-fixture';

function providers(mode) {
  if (mode === 'legacy') return { providers: presetProviders };
  const onlyPassword = mode === 'appOnly';
  return {
    providers: onlyPassword ? presetProviders.filter(id => id !== 'gmail') : presetProviders,
    methods: { gmail: onlyPassword ? ['appPassword'] : ['oauth', 'appPassword'], other: ['appPassword'] },
  };
}

export function connectionFixture() {
  const state = { mode: 'both', links: [], accounts: [], connections: [], grants: [], confirmations: [] };
  const add = ({ email, provider }) => {
    const existing = state.accounts.find(account => account.email === email && account.provider === provider);
    if (existing) return existing;
    const account = { id: 'mail-' + (state.accounts.length + 1), email, provider };
    state.accounts.push(account);
    return account;
  };
  const route = (pathname, method, body) => {
    if (pathname === '/providers') return providers(state.mode);
    if (pathname === '/accounts' && method === 'GET') {
      const accounts = state.mode === 'legacy' ? state.accounts.filter(account => account.provider !== 'other')
        : state.accounts;
      return { accounts };
    }
    if (pathname === '/accounts' && method === 'POST') {
      state.connections.push(body);
      return add(body);
    }
    if (pathname === '/oauth/start') {
      state.grants.push(body);
      return { id: 'grant-1', url: googleGrant };
    }
    if (pathname === '/oauth/finish') {
      state.confirmations.push(body);
      assert.ok(state.grants.length);
      return add(state.grants.at(-1));
    }
    if (pathname.endsWith('/folders')) return { folders: [{ id: 'INBOX', name: '收件箱' }] };
    if (pathname.endsWith('/messages')) return { messages: [], next: '' };
    throw new Error('Unexpected connection fixture route ' + method + ' ' + pathname);
  };
  return Object.assign(state, { route });
}
