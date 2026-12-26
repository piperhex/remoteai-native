import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const vendor = createRequire(new URL('../vendor/package.json', import.meta.url));
const { unzipSync, zipSync, strFromU8, strToU8 } = vendor('fflate');
const center = ([l, t, r, b]) => [(l + r) >> 1, (t + b) >> 1];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const modules = [
  ['notes', 'notes.create', 'notes.back', 'Plan'],
  ['mindMap', 'mindMap.newFrom', 'mindMap.backToFiles', 'Prepare'],
  ['workbooks', 'workbooks.create', 'workbooks.back', 'Review'],
  ['boards', 'boards.create', 'boards.back', 'Organize'],
  ['presentations', 'presentations.new', 'mobile.back', 'Summarize'],
];

async function movePanel(driver, label) {
  const { find, input } = driver;
  const title = label('discovery.moveChat');
  const handle = label('discovery.resizeChat');
  const [x, y] = center((await find(title)).bounds);
  await input('swipe', x, y, x, y - 88, 500);
  const moved = center((await find(title)).bounds)[1];
  assert.ok(moved < y - 12, 'Move by the title bar');
  const [right, bottom] = center((await find(handle)).bounds);
  await input('swipe', right, bottom, right - 46, bottom - 100, 500);
  const [nextRight, nextBottom] = center((await find(handle)).bounds);
  assert.ok(nextRight < right && nextBottom < bottom, 'Resize from the bottom right corner');
}

function editPackage(module, bytes) {
  const parts = unzipSync(bytes);
  const workbook = module === 'workbooks';
  const path = workbook ? 'xl/workbook.xml' : 'ppt/slides/slide1.xml';
  const xml = strFromU8(parts[path]);
  const background = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="D5EFE8"/></a:solidFill></p:bgPr></p:bg>';
  const next = workbook ? xml.replace(/(<sheet\b[^>]*?\bname=")[^"]+"/, '$1发布计划"')
    : xml.replace(/<p:bg\b[^>]*>[\s\S]*?<\/p:bg>/, '').replace('<p:spTree>', background + '<p:spTree>');
  assert.notEqual(next, xml);
  parts[path] = strToU8(next);
  return Buffer.from(zipSync(parts));
}

function replacement(module, bytes) {
  if (module === 'notes') return Buffer.from('明早十点从南门出发。');
  if (module === 'mind-map') {
    const book = JSON.parse(bytes.toString());
    book.sheets[0].root.topic = '发布准备';
    return Buffer.from(JSON.stringify(book));
  }
  if (module === 'boards') {
    const board = JSON.parse(bytes.toString());
    board.appState = { ...board.appState, viewBackgroundColor: '#d5efe8' };
    return Buffer.from(JSON.stringify(board));
  }
  return editPackage(module, bytes);
}

async function editDocument(source, documentRequest) {
  const read = await documentRequest(source, { action: 'read' });
  assert.equal(read.status, 'read');
  const bytes = Buffer.from(read.data, 'base64');
  const data = replacement(source.module, bytes);
  const edit = { action: 'save', revision: digest(bytes), data: data.toString('base64') };
  assert.equal((await documentRequest(source, edit)).status, 'saved');
  assert.equal((await documentRequest(source, edit)).status, 'changed');
  const saved = await documentRequest(source, { action: 'read' });
  assert.equal(saved.status, 'read');
  const result = Buffer.from(saved.data, 'base64');
  if (source.module === 'boards') assert.equal(JSON.parse(result.toString()).appState.viewBackgroundColor, '#d5efe8');
  else if (source.module === 'mind-map') assert.equal(JSON.parse(result.toString()).sheets[0].root.topic, '发布准备');
  else assert.equal(digest(result), digest(data));
}

async function revealReplyAction({ driver, label }, title) {
  const [x1, , x2, top] = (await driver.find(label('discovery.moveChat'))).bounds;
  const bottom = (await driver.find(label('chat.chatMessage'))).bounds[1];
  const x = (x1 + x2) >> 1;
  for (let i = 0; i < 4; i++) {
    const button = await driver.find(title);
    const [, y] = center(button.bounds);
    if (y > top + 12 && y < bottom - 40) return;
    const start = y <= top + 12 ? .2 : .8;
    await driver.input('swipe', x, Math.round(top + (bottom - top) * start),
      x, Math.round(bottom - (bottom - top) * start), 520);
  }
  throw new Error('Reply action out of reach: ' + title);
}

async function checkImageMenu({ driver, label, contextGesture }, title, name) {
  const action = label('filePreview.openInBuiltInBrowser');
  for (const mouse of [true, false]) {
    await contextGesture(title, mouse);
    await driver.find(action, true);
    await driver.capture(name + (mouse ? '-image-mouse' : '-image-touch'));
    await driver.input('keyevent', 4);
    await driver.find(label('discovery.moveChat'));
    assert.ok(!(await driver.screen()).some(row => row.label === action || row.text === action));
  }
}

async function checkPreviews(options, name, all) {
  const { driver, label, peer, waitForAgent } = options;
  const { capture, find, input, tap } = driver;
  const threadId = await waitForAgent(agent => agent.threadId);
  const file = '[出发清单](/tmp/report.md)';
  const item = { id: 'answer', type: 'agentMessage', text: file };
  if (all) {
    const image = await fetch(peer + '/test/preview.png').then(result => result.arrayBuffer());
    item.text = '[路线说明](http://127.0.0.1:18427/fixture/route)\n\n' + file + '\n\n'
      + '![标记图](data:image/png;base64,' + Buffer.from(image).toString('base64') + ')';
  }
  const turn = { id: 'route', status: 'inProgress', items: [item] };
  for (const event of [
    { method: 'turn/started', params: { threadId, turn } },
    { method: 'item/completed', params: { threadId, turnId: turn.id, item } },
  ]) {
    const response = await fetch(peer + '/test/chat-event', { method: 'POST', body: JSON.stringify(event) });
    assert.ok(response.ok);
  }
  const first = all ? '路线说明' : '出发清单';
  await find(first, true, 20);
  const message = label('chat.chatMessage');
  await tap(message);
  await input('text', 'Continue');
  await driver.dismissKeyboard();
  await revealReplyAction(options, first);
  await capture(name + '-answer');
  const enlarge = label('chat.enlarge').replace('{value1}', '标记图');
  for (const [title, expected, type] of [
    ['路线说明', '南门集合', 'website'], ['出发清单', 'const value = 2;', 'file'], [enlarge, '标记图', 'image'],
  ]) {
    if (!all && type !== 'file') continue;
    await revealReplyAction(options, title);
    if (type === 'image') await checkImageMenu(options, title, name);
    await tap(title);
    await find(label('portMappingEditing.accessAddress'), false, 20);
    await find(expected, true, 24);
    await delay(650);
    assert.ok(!(await driver.screen()).some(row => row.label === label('discovery.moveChat')));
    await capture(name + '-' + type);
    await input('keyevent', 4);
    await find(label('discovery.moveChat'));
    assert.equal((await find(message)).text, 'Continue');
  }
}

async function ready(driver, kind) {
  if (kind === 'presentations') await driver.find('1 / 1', true, 55);
  if (kind === 'boards') await driver.find('矩形', true, 30);
  await delay(1200);
}

async function openDocument({ driver, label }, name, [kind, create, back]) {
  const { capture, find, input, tap } = driver;
  const launcher = label('discovery.assistant');
  console.log('Opening', name);
  await tap(label(kind === 'presentations' ? 'discovery.ppt' : kind + '.title'), true);
  await find(launcher, false, 24);
  if (kind === 'notes') {
    await tap(launcher);
    await find(label('discovery.moveChat'));
    await capture(name + '-empty');
    await input('keyevent', 4);
    await find(launcher);
  }
  await tap(label(create));
  if (kind === 'mindMap') await tap(label('mindMap.createFile'));
  if (kind !== 'presentations') await find(label(back), true, 30);
  await ready(driver, kind);
  await driver.dismissKeyboard();
  await capture(name + '-entry');
}

export async function checkAssistant(options) {
  const { driver, label, discoveryList, waitForAgent, documentRequest, prefix } = options;
  const { capture, find, input, tap } = driver;
  const launcher = label('discovery.assistant');
  const move = label('discovery.moveChat');
  const message = label('chat.chatMessage');
  const list = await discoveryList();
  const [x, y] = center(list.bounds);
  const distance = Math.floor((list.bounds[3] - list.bounds[1]) / 3);
  await input('swipe', x, y - distance, x, y + distance, 420);
  for (const entry of options.notesOnly ? modules.slice(0, 1) : modules) {
    const [kind, , , prompt] = entry;
    const name = prefix + '-' + kind;
    const module = kind === 'mindMap' ? 'mind-map' : kind;
    await openDocument(options, name, entry);
    await tap(launcher);
    await find(move);
    await find(message, false, 24);
    await find(label('discovery.ask'), true, 20);
    await tap(message);
    await input('text', prompt);
    if (kind === 'notes') await capture(name + '-keyboard');
    await driver.dismissKeyboard();
    await capture(name + '-draft');
    if (kind === 'notes') {
      await movePanel(driver, label);
      await capture(name + '-resized');
      await tap(label('mindMap.close'));
      await tap(launcher);
      assert.equal((await find(message)).text, prompt);
    }
    await find(label('shared.sendMessage'), false, 25);
    await tap(label('shared.sendMessage'));
    const source = await waitForAgent(agent =>
      agent.attachments?.find(file => file.discovery?.module === module)?.discovery);
    assert.ok(source.binding);
    await editDocument(source, documentRequest);
    await capture(name + '-sent');
    await checkPreviews(options, name, kind === 'notes');
    await input('keyevent', 4);
    await find(launcher);
    if (kind === 'mindMap') await find('发布准备', true, 22);
    if (kind === 'notes') await find('明早十点', true, 22);
    await ready(driver, kind);
    await capture(name + '-returned');
    await input('keyevent', 4);
    await find(label('discovery.back'));
    await tap(label('discovery.back'));
    await find(label('discovery.title'), true, 16);
  }
}
