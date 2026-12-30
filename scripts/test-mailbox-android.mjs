import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';
import { prepareComposerInput } from './fixtures/computer-composer-input.mjs';
import { backgroundMailFixture } from './fixtures/background-mail.mjs';
import { connectionFixture } from './fixtures/mail-connection-methods.mjs';
import { unifiedFixture } from './fixtures/unified-mailbox.mjs';
import { loadingFixture, loadingLabels } from './fixtures/loading-mailbox.mjs';
import { participantMailbox, participantLabels, verifyParticipants } from './fixtures/participant-mailbox.mjs';
import { connectionLabels, verifyMailConnections } from './fixtures/verify-mail-connections.mjs';
import { unifiedLabels, verifyUnifiedMailbox } from './fixtures/verify-unified-mailbox.mjs';
import { richFixture } from './fixtures/rich-mailbox.mjs';
import { templateLetters, verifyMailTemplates } from './fixtures/mail-templates.mjs';
import { richLabels, verifyRichMailbox } from './fixtures/verify-rich-mailbox.mjs';
import { verifyComposeScroll } from './fixtures/verify-mail-compose-scroll.mjs';
import { documentBytes, fileLabels, mailFiles, prepareMailFile, removeMailFile, verifyMailAttachments }
  from './fixtures/verify-mail-attachments.mjs';

// Install the isolated APK built with scripts/discovery-back-fixture.init.gradle.
// Pass --loading with -PmailboxTest and MAIL_FIXTURE_APP_ID=com.codexswitch.mobile.mailboxtest for slow inboxes.
// Pass --unified to exercise merging, account-specific replies and recovery with two connected mailboxes.
// Pass --participants to check sender, recipient and copy fields in the inbox and QQ Sent Messages.
// Pass --connection-methods to verify provider capabilities, sign-in, setup links and manual server settings.
// Pass --compose-scroll to verify long drafts, the keyboard and header actions. Add --plain for the basic editor.
// Use --font-scale=1.0 or --font-scale=1.3 to repeat one size across both themes.
const port = 18427;
const app = process.env.MAIL_FIXTURE_APP_ID || 'com.codexswitch.mobile.discoverybacktest';
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the physical test device.');
const unified = process.argv.includes('--unified');
const participants = process.argv.includes('--participants');
const loading = process.argv.includes('--loading');
const backgroundAlerts = process.argv.includes('--background-alert');
const unreadBadges = backgroundAlerts || process.argv.includes('--unread');
const backgroundFixture = backgroundMailFixture();
const connections = process.argv.includes('--connection-methods');
const attachments = process.argv.includes('--attachments');
const retryAttachment = process.argv.includes('--attachment-retry');
const templates = process.argv.includes('--templates');
const composeScroll = process.argv.includes('--compose-scroll');
const plainCompose = composeScroll && process.argv.includes('--plain');
const rich = templates || process.argv.includes('--rich') || attachments || composeScroll;
const fontScales = ['1.0', '1.3'];
const selectedScale = process.argv.find(arg => arg.startsWith('--font-scale='))?.split('=')[1];
if (selectedScale !== undefined) assert.ok(fontScales.includes(selectedScale), 'Choose a supported font scale.');
const evidenceFolder = loading ? 'mailbox-loading-android' : backgroundAlerts ? 'mail-background' : unreadBadges ? 'mail-unread' : attachments ? 'mailbox-attachments-android' : rich ? 'mailbox-rich-android' : connections ? 'mailbox-gmail-auth-android' : unified ? 'mailbox-unified-android'
  : 'mailbox-redesign-android';
const composeFolder = 'mail-compose-' + (plainCompose ? 'plain' : 'rich');
const output = fileURLToPath(new URL('../.codex-tmp/' +
  (participants ? 'mail-participants' : composeScroll ? composeFolder : templates ? 'mail-templates' : evidenceFolder) +
  '/', import.meta.url));
const exec = promisify(execFile);
const flags = { windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 };
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], flags)).stdout.trim();
const mail = key => zh['client.mail.' + key];
const account = { id: 'account-1', provider: 'qq', email: 'reader@example.test' };
const secondAccount = { id: 'account-2', provider: 'gmail', email: 'review@example.test' };
const customFolder = '其他文件夹/QQ邮件订阅';
const folderIds = ['INBOX', 'Deleted Messages', 'Drafts', 'Junk', 'Sent Messages', customFolder];
const message = { id: '1', subject: '本周会议安排', from: '林海 <lin@example.test>', date: '2026-12-09T02:05:00Z' };
const sample = [
  { ...message, unread: true },
  { id: '2', from: '设计团队 <design@example.test>', subject: '移动端收件箱的第二版设计',
    date: '2026-12-09T01:12:00Z', unread: false },
  { id: '3', from: '客户成功 <customer@example.test>', subject: '周五回访记录：三个值得跟进的问题',
    date: '2026-12-08T08:20:00Z', unread: true },
  { id: '4', from: '沈秋 <qiu@example.test>', subject: '请确认十二月预算', date: '2026-12-08T02:00:00Z', unread: false },
  { id: '5', from: '安娜 <anna@example.test>', subject: '回复：周三的工作坊', date: '2026-12-07T07:00:00Z', unread: false },
  { id: '6', from: '产品运营 <product@example.test>', subject: '十二月产品简报', date: '2026-12-06T03:00:00Z', unread: true },
];
const letter = ['大家好，', '本周的设计评审安排在周五下午三点。我们会一起确认移动端收件箱的交互细节，并留出时间讨论上次收集的意见。',
  '会前请整理好需要讨论的问题。', '林海'].join('\n\n');
const reply = '收到，我会提前整理好这次评审的问题。';
let accounts = [];
let messages = [];
let theme = 'light';
let sent;
let fixtureError;
let unifiedData;
let loadingData;
let connectionData;
let richData;
let keepMailboxCache = false;

function mailboxRoute(request, pathname, body, url) {
  assert.equal(request.headers.authorization, 'Bearer fixture-access');
  if (pathname === '/unread' && backgroundAlerts) return backgroundFixture.route(url, account.id);
  if (loading) return loadingData.route(pathname, url);
  if (participants) return participantMailbox(pathname, url);
  // This fixture inspects the manual retry before an automatic poll can recover the same failed account.
  if (unified && pathname === '/unread') return { counts: {}, refreshSeconds: 300 };
  if (pathname === '/unread') return { counts: unreadBadges
    ? { [account.id]: messages.filter(row => row.unread).length } : {} };
  if (plainCompose && pathname === '/providers') return { providers: ['qq'], features: { attachments: true } };
  if (rich) return richData.route(pathname, url, body);
  if (connections) {
    if (pathname === '/accounts' && request.method === 'GET') {
      assert.equal(url.searchParams.get('include'), connectionData.mode === 'legacy' ? null : 'other');
    }
    return connectionData.route(pathname, request.method, body);
  }
  if (unified && pathname === '/providers') {
    return { providers: ['qq', 'gmail'], features: { search: true, markAllRead: true } };
  }
  if (pathname === '/providers') return { providers: ['qq', 'netease163', 'netease126', 'icloud', 'gmail', 'outlook'] };
  if (unified) return unifiedData.route(pathname, url, body);
  if (pathname === '/accounts' && request.method === 'POST') {
    assert.deepEqual(body, { provider: 'qq', email: account.email, authorizationCode: 'fixturecode' });
    accounts = [account];
    return account;
  }
  if (pathname === '/accounts') return { accounts };
  if (pathname === '/oauth/start') {
    assert.deepEqual(body, { provider: 'gmail', email: secondAccount.email });
    return { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=mailbox-fixture', id: 'fixture-grant' };
  }
  if (pathname === '/oauth/finish') {
    assert.deepEqual(body, { id: 'fixture-grant', code: '123456' });
    accounts = [account, secondAccount]; return secondAccount;
  }
  if (pathname.endsWith('/folders')) return { folders: folderIds.map(id => ({ id, name: id })) };
  if (backgroundAlerts && pathname.endsWith('/messages')) return backgroundFixture.inbox(messages);
  if (pathname === '/accounts/account-2/messages') return { messages: [], next: '' };
  if (pathname.endsWith('/messages')) {
    assert.ok(folderIds.includes(url.searchParams.get('folder')), 'Use the original IMAP mailbox ID');
    if (url.searchParams.get('folder') !== 'INBOX') return { messages: [], next: '' };
    if (messages === sample && url.searchParams.get('before') === '2') {
      return { messages: [{ ...message, id: '7', subject: '项目进展', unread: false }], next: '' };
    }
    return { messages, next: messages === sample ? '2' : '' };
  }
  const messageId = pathname.match(/\/messages\/(\d+)$/)?.[1];
  if (messageId) {
    const item = messages.find(entry => entry.id === messageId);
    assert.ok(item);
    if (unreadBadges) messages = messages.map(row => row.id === item.id ? { ...row, unread: false } : row);
    return { ...item, body: letter, unread: false, replyTo: 'lin@example.test',
      internetMessageId: '<meeting@example.test>' };
  }
  if (pathname.endsWith('/send')) { sent = { pathname, ...body }; return {}; }
  if (request.method === 'DELETE') { accounts = []; return {}; }
  throw new Error('Unexpected fixture route ' + pathname);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (rich && ['/charts', '/review'].includes(url.pathname)) {
    richData.visits.push(request.url);
    const title = url.pathname === '/charts' ? 'Observatory chart' : 'Design review notes';
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><meta name="viewport" content="width=device-width"><title>' + title
      + '</title><main><h1>' + title + '</h1></main>');
    return;
  }
  const routes = { '/fixture/config': { theme, recordMailLinks: connections || rich, keepMailboxCache, recordMailFiles: attachments },
    '/devices': { devices: [] }, '/devices/providers': { providers: [] },
    '/sync/accounts/summary': { accounts: [] }, '/sync/ssh-profiles': [], '/auth/me': { id: 'discovery',
      email: 'discovery@example.test', role: 'user' }, '/sync/totp': { entries: [], tombstones: [], modifiedAt: '' } };
  const mailbox = '/api/mailbox';
  let result = routes[url.pathname];
  if (attachments && request.method === 'POST' && url.pathname === '/fixture/mail-file') {
    let body = ''; for await (const chunk of request) body += chunk;
    richData.file = JSON.parse(body); result = {};
  }
  if (attachments && url.pathname === mailbox + '/accounts/account-1/messages/1.1/attachments/2') {
    if (request.headers.authorization !== 'Bearer fixture-access' || url.searchParams.get('folder') !== 'INBOX') {
      response.writeHead(403); response.end(); return;
    }
    richData.fileRequests = (richData.fileRequests ?? 0) + 1;
    const partial = retryAttachment && richData.fileRequests === 1;
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': documentBytes.length,
      ...(partial && { 'Content-Range': 'bytes 0-' + (documentBytes.length - 1) + '/' + (documentBytes.length + 1) }) });
    response.end(documentBytes); return;
  }
  if ((connections || rich) && request.method === 'POST' && url.pathname === '/fixture/mail-link') {
    let body = '';
    for await (const chunk of request) body += chunk;
    (rich ? richData : connectionData).links.push(JSON.parse(body).url);
    result = {};
  }
  if (url.pathname.startsWith(mailbox)) {
    let body = '';
    for await (const chunk of request) body += chunk;
    try {
      if (rich && richData.hold) await richData.hold;
      if (!rich || !richData.offline) result = await mailboxRoute(request, url.pathname.slice(mailbox.length), JSON.parse(body || '{}'), url);
      if (rich && /\/messages\/[^/]+$/.test(url.pathname)) richData.detailRequests++;
    }
    catch (error) { fixtureError = error; }
  }
  response.writeHead(result ? 200 : 503, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(result ?? {}));
});

async function find(label, { field, button, contains, picker, system } = {}) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (fixtureError) throw fixtureError;
    const xml = await hierarchy(adb);
    await writeFile(path.join(output, 'layout.xml'), xml);
    const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
      [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])));
    const packageMatches = node => picker ? ['com.google.android.documentsui', 'com.android.documentsui'].includes(node.package) : node.package === (system ? 'com.android.systemui' : app);
    const picked = nodes.findLast(node => packageMatches(node) && (!field || node.class === 'android.widget.EditText')
      && (!button || node.class === 'android.widget.Button')
      && [node.text, node['content-desc']].some(value => contains ? value?.includes(label) : value === label));
    if (picked) return picked;
    await delay(200);
  }
  throw new Error('Missing native control ' + label);
}
async function tap(label, options) {
  const node = await find(label, options);
  const [l, top, r, b] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  await adb('shell', 'input', 'tap', String((l + r) >> 1), String((top + b) >> 1));
  await delay(250);
}
const openAccounts = () => tap(mail('accounts'), { button: true, contains: true });

async function type(label, text, selectAll = false) {
  await tap(label, { field: true });
  const entered = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    '/data/local/tmp/computer-input.jar', '-c', 'dev.codexswitch.testing.ComputerComposerInput',
    '-e', 'package', app, '-e', 'focused', 'true', '-e', 'text64', Buffer.from(text, 'utf8').toString('base64'),
    ...(selectAll ? ['-e', 'selectAll', 'true'] : []));
  assert.ok(entered.includes('OK (1 test)'), entered);
  await delay(350);
  // WebView may reset the accessibility selection as it applies the text change. Select the settled draft.
  if (selectAll) {
    const editor = await find(text, { field: true });
    assert.equal(editor.focused, 'true');
    await adb('shell', 'input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_A');
  } else if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) {
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  }
}
async function screenshot(label) {
  await delay(300);
  const { stdout } = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { ...flags, encoding: 'buffer' });
  await writeFile(path.join(output, label + '.png'), stdout);
}
async function verifyAppBadge(expected) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const dump = await adb('shell', 'dumpsys', 'notification');
    const badge = dump.split(/(?=\n\s+NotificationRecord\()/).find(record => {
      const header = record.trimStart().split('\n')[0];
      return header.startsWith('NotificationRecord(') && header.includes(`pkg=${app} `) && header.includes('id=7305 ');
    });
    if (Number(badge?.match(/\bnumber=(\d+)/)?.[1]) === expected) return;
    await delay(250);
  }
  throw new Error('Android did not publish the expected unread badge count ' + expected);
}
async function verifyReadingPosition(prefix) {
  const last = '通知 24';
  const before = await find(last, { contains: true });
  await screenshot(prefix + 'last');
  await tap(last, { contains: true }); await find(mail('reply'));
  assert.ok(!(await hierarchy(adb)).includes('通知 23'), 'The background inbox must be hidden from accessibility.');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await find(mail('compose'));
  const after = await find(last, { contains: true });
  assert.equal(after.bounds, before.bounds, 'Returning from a message must preserve the inbox position.');
  await screenshot(prefix + 'return');
}
async function enterDiscovery() {
  const home = zh['client.chat.openChatList'];
  await find(home);
  const discover = zh['client.discovery.title'] + (unreadBadges ? ', 2' : '');
  const mailbox = mail('title') + (unreadBadges ? ', 2' : '');
  await tap(discover);
  try { await find(mailbox); }
  catch (error) {
    // A font-scale activity recreation can finish while the first navigation tap is being delivered.
    if (!(await hierarchy(adb)).includes(home)) throw error;
    await tap(discover); await find(mailbox);
  }
}
async function verify(scale) {
  const prefix = 'android-' + theme + '-' + scale + '-';
  const size = (await adb('shell', 'wm', 'size')).match(/(\d+)x(\d+)(?![\s\S]*\d+x\d+)/);
  const center = String(Math.round(Number(size[1]) / 2));
  const y = fraction => String(Math.round(Number(size[2]) * fraction));
  const swipe = up => adb('shell', 'input', 'swipe', center, y(up ? .3 : .76), center, y(up ? .76 : .3), '280');
  backgroundFixture.reset();
  accounts = unreadBadges ? [account] : []; sent = undefined;
  messages = unreadBadges ? sample.slice(0, 3) : sample;
  if (unified) unifiedData = unifiedFixture();
  if (loading) loadingData = loadingFixture();
  if (connections) connectionData = connectionFixture();
  if (rich) richData = richFixture(attachments || composeScroll ? mailFiles : undefined, 'http://127.0.0.1:' + port);
  if (templates) richData.templates = templateLetters();
  keepMailboxCache = false;
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await enterDiscovery();
  if (backgroundAlerts) return backgroundFixture.verify({ adb, app, tap, find, screenshot, prefix, mail });
  if (unreadBadges) {
    await verifyAppBadge(2);
    await screenshot(prefix + 'discover');
    await tap(mail('title') + ', 2'); await tap(message.subject, { contains: true }); await find(mail('reply'));
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find(mail('compose'));
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find(mail('title') + ', 1');
    await find(zh['client.discovery.title'] + ', 1');
    await verifyAppBadge(1);
    await screenshot(prefix + 'after-read');
    assert.equal(messages.filter(row => row.unread).length, 1);
    console.log('PASS unread mail navigation and reading', theme, scale);
    return;
  }
  if (unified || connections || rich || loading || participants) {
    await tap(mail('title'));
    const ui = { tap, find, type, swipe, mail, openAccounts, browserAddress: zh['client.portMappingEditing.accessAddress'],
      xml: () => hierarchy(adb),
      restartMailbox: async () => {
        keepMailboxCache = true;
        await adb('shell', 'am', 'force-stop', app);
        await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
        await enterDiscovery();
        await tap(mail('title'));
      },
      snap: state => screenshot(prefix + state), back: () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'),
      enterWords: async (first, second) => {
        await adb('shell', 'input', 'text', first);
        // A phonetic IME can hold this word in its candidate strip until the user confirms it.
        if (!(await hierarchy(adb)).includes('text="' + first + '"')) await adb('shell', 'input', 'keyevent', 'KEYCODE_SPACE');
        await find(first);
        await adb('shell', 'input', 'keyevent', 'KEYCODE_SPACE');
        await adb('shell', 'input', 'text', second);
        const phrase = first + ' ' + second;
        if (!(await hierarchy(adb)).includes('text="' + phrase + '"')) await adb('shell', 'input', 'keyevent', 'KEYCODE_SPACE');
        await find(phrase);
        return phrase;
      },
      dismissKeyboard: async () => {
        if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) {
          await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
        }
      },
    };
    if (composeScroll) await verifyComposeScroll({ ...ui, swipeEditor: async ([l, t, r, b], down) => {
      const x = String(Math.round((l + r) / 2));
      const near = String(Math.round(t + (b - t) * .15)), far = String(Math.round(t + (b - t) * .85));
      await adb('shell', 'input', 'swipe', x, down ? near : far, x, down ? far : near, '280');
    } }, richData, !plainCompose);
    else if (participants) await verifyParticipants(ui);
    else if (loading) await loadingData.verify({ ...ui, syncing: zh['client.app.syncing'] });
    else if (attachments) await verifyMailAttachments(ui, richData, zh['client.downloads.downloads'], retryAttachment);
    else if (templates) await verifyMailTemplates(ui);
    else if (rich) await verifyRichMailbox(ui, richData);
    else if (connections) await verifyMailConnections(ui, connectionData);
    else await verifyUnifiedMailbox(ui, unifiedData);
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find(zh['client.discovery.ssh']);
    const scenario = participants ? 'mail participants' : loading ? 'slow mailbox' : composeScroll ? composeFolder
      : rich ? 'rich mailbox' : connections ? 'mail connections' : 'unified inbox';
    console.log('PASS', scenario, 'Android', theme, scale);
    return;
  }
  await screenshot(prefix + 'discover');
  await tap(mail('title')); await find(mail('emptyTitle')); await screenshot(prefix + 'empty');
  await tap(mail('addAccount')); await find(mail('authorizationCode'));
  await type(mail('email'), account.email); await screenshot(prefix + 'connect');
  await type(mail('authorizationCode'), 'fixturecode');
  await swipe(); await tap(mail('connect'));
  await find(message.subject, { contains: true }); await screenshot(prefix + 'inbox');
  for (let i = 0; i < 3; i++) await swipe();
  await find('项目进展', { contains: true });
  for (let i = 0; i < 3; i++) await swipe(true);
  await tap([account.email, mail('folders'), mail('inbox')].join(', '));
  for (const role of ['trash', 'drafts', 'junk', 'sent']) await find(mail('folder.' + role));
  await find(customFolder); await screenshot(prefix + 'folders');
  await tap(mail('folder.sent')); await find(mail('empty')); await screenshot(prefix + 'empty-folder');
  await tap([account.email, mail('folders'), mail('folder.sent')].join(', ')); await tap(mail('inbox'));
  await tap(message.subject, { contains: true }); await find(mail('reply')); await screenshot(prefix + 'read');
  await tap(mail('reply')); await find(account.email);
  await type(mail('body'), reply); await screenshot(prefix + 'reply');
  await swipe(); await tap(mail('send'));
  await find(mail('sent')); assert.deepEqual(sent, { pathname: '/accounts/account-1/send',
    to: 'lin@example.test', subject: 'Re: ' + message.subject,
    body: reply, inReplyTo: '<meeting@example.test>' });
  await openAccounts(); await tap(mail('addAccount')); await tap(mail('gmail'));
  await type(mail('email'), secondAccount.email); await screenshot(prefix + 'oauth');
  await swipe(); await tap(mail('continueConnection'));
  await find(zh['client.portMappingEditing.accessAddress'], { field: true });
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find(mail('confirmationCode'));
  await type(mail('confirmationCode'), '123456'); await delay(450);
  await swipe(); await swipe(); await screenshot(prefix + 'confirmation');
  await tap(mail('finishConnection')); await find(mail('empty')); await openAccounts();
  await find(secondAccount.email); await screenshot(prefix + 'accounts'); await tap(account.email);
  await find(message.subject, { contains: true }); await openAccounts(); await tap(secondAccount.email);
  await find(mail('empty')); await screenshot(prefix + 'switch');
  await tap(mail('compose')); await find(secondAccount.email); await type(mail('to'), 'design@example.test');
  await type(mail('subject'), '评审会前准备'); await type(mail('body'), '材料已整理好，我们周五见。');
  await screenshot(prefix + 'compose'); await swipe(); await tap(mail('send')); await find(mail('sent'));
  assert.deepEqual(sent, { pathname: '/accounts/account-2/send', to: 'design@example.test',
    subject: '评审会前准备', body: '材料已整理好，我们周五见。' });
  accounts = [account];
  messages = Array.from({ length: 24 }, (_, i) => ({ ...message, subject: '通知 ' + (i + 1), id: String(i + 1) }));
  await tap(mail('refresh')); await find('通知 1', { contains: true }); await screenshot(prefix + 'overflow');
  for (let i = 0; i < 8; i++) await swipe();
  await verifyReadingPosition(prefix);
  await openAccounts(); await tap(mail('disconnect')); await find(mail('confirmDisconnect'));
  await screenshot(prefix + 'disconnect');
  await tap(mail('disconnect')); await find(mail('emptyTitle'));
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find(zh['client.discovery.ssh']);
  console.log('PASS Android', theme, scale);
}

async function writeGallery() {
  const names = await readdir(output);
  const labels = attachments ? fileLabels : rich ? richLabels : connections ? connectionLabels : unified ? unifiedLabels : { discover: '发现页入口', empty: '尚未连接邮箱',
    connect: '客户端授权码登录', oauth: 'Gmail 授权入口',
    confirmation: '授权确认码', accounts: '管理邮箱', inbox: '收件箱', folders: '选择文件夹', 'empty-folder': '空文件夹',
    read: '阅读邮件', reply: '回复邮件',
    switch: '切换账号', compose: '写邮件',
    overflow: '长列表', last: '长列表末条', return: '读信后返回原位置', disconnect: '移除邮箱确认' };
  const states = participants ? participantLabels : loading ? loadingLabels
    : backgroundAlerts ? { notification: '后台新邮件通知与摘要', mailbox: '点按通知打开邮箱' }
    : unreadBadges ? { discover: '两封未读邮件', 'after-read': '阅读后剩余一封' }
    : composeScroll ? { short: '空白正文', start: '长正文开头', end: '长正文末尾', keyboard: '打开键盘' }
    : templates ? { banner: '横幅与图片链接', card: '通知卡片与二维码' } : labels;
  const sections = ['light', 'dark'].flatMap(mode => ['1.0', '1.3'].map(scale => {
    const heading = 'Android · ' + (mode === 'light' ? '浅色' : '深色') + ' · 系统字体 ' + scale;
    const entries = Object.entries(states).flatMap(([state, label]) => {
      const file = 'android-' + mode + '-' + scale + '-' + state + '.png';
      if (!names.includes(file)) return [];
      return '<figure><a href="' + file + '"><img loading="lazy" src="' + file + '" alt="' + heading + ' · ' +
        label + '"></a><figcaption>' + label + '</figcaption></figure>';
    });
    return '<section><h2>' + heading + '</h2><div>' + entries.join('') + '</div></section>';
  }));
  await writeFile(path.join(output, 'index.html'), '<!DOCTYPE html><html lang="zh"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>邮箱 · Android 真机截图</title>' +
    '<style>body{font:16px system-ui;max-width:1450px;margin:auto;padding:24px;color:#17251f;background:#f5f7f6}' +
    'section div{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:16px}' +
    'figure{margin:0}img{display:block;width:100%;height:auto}figcaption{padding:6px 0}</style>' +
    '<main><h1>邮箱 · Android 真机截图</h1>' + sections.join('') + '</main></html>');
}

await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
await prepareComposerInput({ adb, output });
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  if (attachments || composeScroll) await prepareMailFile(adb, output);
  await adb('reverse', 'tcp:' + port, 'tcp:' + port);
  await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
  for (const mode of ['light', 'dark']) {
    theme = mode;
    for (const scale of selectedScale ? [selectedScale] : fontScales) await verify(scale);
  }
  await writeGallery();
} finally {
  loadingData?.release();
  if (attachments || composeScroll) await removeMailFile(adb);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('reverse', '--remove', 'tcp:' + port);
  server.close();
}
