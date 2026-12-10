import assert from 'node:assert/strict';
import { credentialGuides, customAddress, gmailAddress, googleGrant } from './mail-connection-methods.mjs';

export const connectionLabels = {
  oauth: 'Gmail 默认 Google 登录', password: 'Gmail App 专用密码', 'password-ready': 'App 专用密码已填写',
  confirm: 'Google 授权确认', connected: '成功连接收件箱', legacy: '旧服务器 Google 登录',
  'app-only': '仅支持 App 专用密码', outlook: 'Outlook 授权',
  qq: 'QQ 授权码帮助', netease163: '网易 163 授权码帮助', netease126: '网易 126 授权码帮助', icloud: 'iCloud 授权码帮助',
  'qq-browser': '内置浏览器 · QQ 帮助', 'netease163-browser': '内置浏览器 · 网易 163 帮助',
  'netease126-browser': '内置浏览器 · 网易 126 帮助', 'icloud-browser': '内置浏览器 · iCloud 帮助',
  'password-browser': '内置浏览器 · Google 专用密码', 'oauth-browser': '内置浏览器 · Google 授权',
  manual: '其他邮箱和服务器', ports: '选择加密端口', 'manual-ready': '已填写自定义服务器与密码',
};
const input = { field: true };
const button = { button: true };
const synthetic = 'abcd efgh ijkl mnop';
const hasLabel = (xml, label) => xml.includes('content-desc="' + label + '"') || xml.includes('text="' + label + '"');
const hasControl = (xml, label, options) => {
  const nodes = xml.match(/<node\b[^>]*>/g) ?? [];
  return nodes.some(node => hasLabel(node, label) && (!options?.field || node.includes('android.widget.EditText'))
    && (!options?.button || node.includes('android.widget.Button')));
};

async function reach(ui, label, options, up = false) {
  for (let i = 0; i < 4; i++) {
    if (hasControl(await ui.xml(), label, options)) return;
    await ui.swipe(up);
  }
  await ui.find(label, options);
}
async function choose(ui, key) {
  const label = ui.mail(key);
  await reach(ui, label, undefined, true);
  await ui.tap(label);
}
async function enter(ui, key, text) {
  const label = ui.mail(key);
  await reach(ui, label, input);
  await ui.type(label, text);
}
async function addAnother(ui) {
  await ui.tap(ui.mail('accounts'));
  await ui.tap(ui.mail('addAccount'));
  await ui.find(ui.mail('gmail'));
}
async function showSubmit(ui, key, state) {
  await ui.swipe();
  await ui.swipe();
  const node = await ui.find(ui.mail(key), button);
  assert.equal(node.enabled, 'true');
  await ui.snap(state);
}
async function returnFromProvider(ui, data, url, screenshot) {
  const address = await ui.find(ui.browserAddress, input);
  const host = new URL(address.text).hostname;
  // The app-password page redirects signed-out Google users to its sign-in host.
  assert.ok(host === new URL(url).hostname || (url === credentialGuides.gmail && host === 'accounts.google.com'),
    address.text);
  assert.deepEqual(data.links, [], 'Setup must stay in the app browser');
  if (screenshot) await ui.snap(screenshot + '-browser');
  await ui.back();
  await ui.find(ui.mail('addAccount'));
}
async function verifyGuides(ui, data) {
  for (const provider of ['qq', 'netease163', 'netease126', 'icloud']) {
    await choose(ui, provider);
    await reach(ui, ui.mail('getAuthorizationCode'));
    await ui.tap(ui.mail('getAuthorizationCode'));
    await returnFromProvider(ui, data, credentialGuides[provider], provider);
    await ui.snap(provider);
  }
}
async function verifyPassword(ui, data) {
  await choose(ui, 'gmail');
  await ui.find(ui.mail('googleSignIn'));
  await enter(ui, 'email', gmailAddress);
  await ui.snap('oauth');
  await choose(ui, 'useAppPassword');
  await ui.snap('password');
  await enter(ui, 'appPassword', 'too-short');
  await reach(ui, ui.mail('connect'), button);
  assert.equal((await ui.find(ui.mail('connect'), button)).enabled, 'false');
  await choose(ui, 'googleSignIn');
  await choose(ui, 'useAppPassword');
  await reach(ui, ui.mail('appPassword'), input);
  assert.equal((await ui.find(ui.mail('appPassword'), input)).text, '');
  await enter(ui, 'appPassword', synthetic);
  const field = await ui.find(ui.mail('appPassword'), input);
  assert.equal(field.password, 'true');
  assert.ok(!(await ui.xml()).includes(synthetic));
  await reach(ui, ui.mail('manageGoogleAppPasswords'));
  await ui.tap(ui.mail('manageGoogleAppPasswords'));
  await returnFromProvider(ui, data, credentialGuides.gmail, 'password');
  await showSubmit(ui, 'connect', 'password-ready');
  await ui.tap(ui.mail('connect'), button);
  await ui.find(ui.mail('empty'));
  assert.deepEqual(data.connections.at(-1), { provider: 'gmail', email: gmailAddress,
    authorizationCode: 'abcdefghijklmnop', authMethod: 'appPassword' });
  assert.equal(data.grants.length, 0);
  await ui.snap('connected');
}
async function verifyGoogleOAuth(ui, data) {
  await addAnother(ui);
  await choose(ui, 'gmail');
  await enter(ui, 'email', gmailAddress);
  await reach(ui, ui.mail('continueConnection'), button);
  await ui.tap(ui.mail('continueConnection'), button);
  await returnFromProvider(ui, data, googleGrant, 'oauth');
  await ui.find(ui.mail('confirmationCode'), input);
  assert.deepEqual(data.grants.at(-1), { provider: 'gmail', email: gmailAddress });
  await reach(ui, ui.mail('continueConnection'), button);
  await ui.tap(ui.mail('continueConnection'), button);
  await returnFromProvider(ui, data, googleGrant);
  assert.equal(data.grants.length, 1);
  await reach(ui, ui.mail('googleSignIn'), undefined, true);
  const nodes = (await ui.xml()).match(/<node\b[^>]*>/g) ?? [];
  assert.ok(nodes.some(node => node.includes('content-desc="' + ui.mail('googleSignIn') + '"')
    && node.includes('enabled="false"')));
  await enter(ui, 'confirmationCode', '123456');
  await showSubmit(ui, 'finishConnection', 'confirm');
  await ui.tap(ui.mail('finishConnection'), button);
  await ui.find(ui.mail('empty'));
  assert.deepEqual(data.confirmations.at(-1), { id: 'grant-1', code: '123456' });
}
async function setPort(ui, key, current, desired) {
  const label = ui.mail(key) + ', ' + current;
  await reach(ui, label);
  await ui.tap(label);
  await ui.find(desired);
  if (key === 'smtpPort') await ui.snap('ports');
  await ui.tap(desired);
  await ui.find(ui.mail(key) + ', ' + desired);
}
async function verifyManual(ui, data) {
  await addAnother(ui);
  await choose(ui, 'outlook');
  await reach(ui, ui.mail('continueConnection'), button);
  const outlook = await ui.xml();
  for (const key of ['appPassword', 'useAppPassword', 'getAuthorizationCode', 'customPassword']) {
    assert.ok(!hasLabel(outlook, ui.mail(key)));
  }
  await ui.snap('outlook');
  await choose(ui, 'other');
  await enter(ui, 'email', customAddress);
  await enter(ui, 'imapHost', 'invalid');
  await enter(ui, 'smtpHost', 'smtp.team.example.test');
  await enter(ui, 'customPassword', 'fixture credential');
  await reach(ui, ui.mail('connect'), button);
  assert.equal((await ui.find(ui.mail('connect'), button)).enabled, 'false');
  await reach(ui, ui.mail('imapHost'), input, true);
  await enter(ui, 'imapHost', 'imap.team.example.test');
  await ui.snap('manual');
  await setPort(ui, 'imapPort', '993 · TLS', '143 · STARTTLS');
  await setPort(ui, 'smtpPort', '465 · TLS', '587 · STARTTLS');
  await showSubmit(ui, 'connect', 'manual-ready');
  assert.ok(!(await ui.xml()).includes('fixture credential'));
  await ui.tap(ui.mail('connect'), button);
  await ui.find(ui.mail('empty'));
  assert.deepEqual(data.connections.at(-1), { provider: 'other', email: customAddress,
    authorizationCode: 'fixture credential', authMethod: 'appPassword', servers: {
      imapHost: 'imap.team.example.test', imapPort: 143, smtpHost: 'smtp.team.example.test', smtpPort: 587,
    } });
}
async function verifyCatalog(ui, data, mode) {
  data.mode = mode;
  await ui.tap(ui.mail('refresh'));
  await ui.find(ui.mail('empty'));
  await addAnother(ui);
  if (mode === 'legacy') assert.ok(!hasLabel(await ui.xml(), ui.mail('other')));
  await choose(ui, 'gmail');
  const label = mode === 'legacy' ? 'continueConnection' : 'appPassword';
  await reach(ui, ui.mail(label));
  assert.ok(!hasLabel(await ui.xml(), ui.mail('signInMethod')));
  await ui.snap(mode === 'legacy' ? 'legacy' : 'app-only');
  await ui.back();
  await ui.find(ui.mail('empty'));
}
export async function verifyMailConnections(ui, data) {
  await ui.tap(ui.mail('addAccount'));
  await verifyGuides(ui, data);
  await verifyPassword(ui, data);
  await verifyGoogleOAuth(ui, data);
  await verifyManual(ui, data);
  await verifyCatalog(ui, data, 'appOnly');
  await verifyCatalog(ui, data, 'legacy');
}
