import type { Message, Messages } from '@remoteai/i18n';
import { resources as clientResources } from '@remoteai/i18n/client';
import { displayText } from './index';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, expect, it } from 'vitest';


import { interpolate, translateMessage } from "../../vendor/shared/localization/messages";
import { getInterfaceLanguage, setInterfaceLanguage, subscribeInterfaceLanguage } from
  "../../vendor/shared/localization/interfaceLanguage";
import { systemLanguage } from "../../vendor/shared/localization/language";
import { composerPatch, composerLabel, mobileComposerLabels } from '../../vendor/shared/remote-chat/composer';
import { settingShortLabel } from '../../vendor/shared/remote-chat/settingsPresentation';
import { persistentAstra } from '../../vendor/shared/remote-chat/testing/settingsFixture';
import { settingOptions, settingValue } from '../../vendor/shared/remote-chat/settingsMenu';
import { collaborationSummary } from '../../vendor/shared/conversation/collaborationActivity';

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort();
const dictionaries: Messages[] = [clientResources.en, clientResources.ru, clientResources.ja];
const variants = (message: Message) => typeof message === 'string'
  ? [message] : Object.values(message).filter(value => value !== undefined);
afterEach(() => setInterfaceLanguage('zh'));

it('covers all explicitly translated native copy in every released language', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const files = readdirSync(root, { recursive: true }).map(String)
    .filter(file => /\.tsx?$/.test(file) && !/\.test\.|\.generated\./.test(file)).map(file => join(root, file));
  files.push(join(root, '../App.tsx'));
  for (const file of files) {
    const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText(ast) === 't') {
        const source = node.arguments[0];
        if (source && ts.isStringLiteralLike(source)) {
          const original = clientResources.zh[source.text as keyof typeof clientResources.zh];
          const expected = placeholders(typeof original === 'string' ? original : original.other);
          for (const dictionary of dictionaries) {
            expect(Object.hasOwn(dictionary, source.text), `${file}: ${source.text}`).toBe(true);
            for (const template of variants(dictionary[source.text])) {
              expect(placeholders(template), source.text).toEqual(expected);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
});

it('formats Git file counts in each client language, including singular and Russian plural forms', () => {
  for (const [language, expected] of [
    ['zh', ['1 个文件', '2 个文件', '5 个文件']],
    ['en', ['1 file', '2 files', '5 files']],
    ['ja', ['1 ファイル', '2 ファイル', '5 ファイル']],
    ['ru', ['1 файл', '2 файла', '5 файлов']],
  ] as const) {
    const counts = [1, 2, 5].map(count => translateMessage(language, 'client.gitStaging.fileCount', { count }));
    expect(counts).toEqual(expected);
  }
});

it('preserves untrusted values and ignores inherited dictionary properties', () => {
  for (const language of ['zh', 'en', 'ru', 'ja'] as const) {
    for (const text of ['toString', '__proto__', 'constructor', 'my_file.ts', '用户写的内容']) {
      expect(displayText(text, {}, language)).toBe(text);
    }
    expect(translateMessage(language, "client.mobile.couldNotUseCredit", { value1: '$& {value1} <script>测试</script>' }))
      .toContain('$& {value1} <script>测试</script>');
  }
  expect(interpolate('{first} / {second}', { first: '{second}', second: 'replacement' }))
    .toBe('{second} / replacement');
});

it('localizes Ultra and Ultrafast without changing the saved choices', () => {
  const selection = { model: persistentAstra.model, effort: 'ultra', speed: 'ultrafast', access: 'read-only' } as const;
  const models = [persistentAstra];
  const speeds = settingOptions('speed', models, selection);
  const speed = speeds.find(option => option.value === selection.speed)!;
  for (const [language, effort, shortSpeed, fullSpeed] of [
    ['zh', '超高', '超快', '超快模式'],
    ['en', 'Ultra', 'Ultrafast', 'Ultrafast mode'],
  ] as const) {
    setInterfaceLanguage(language);
    expect(settingValue('effort', models, selection, displayText)).toBe(effort);
    expect(displayText(settingShortLabel('speed', speed))).toBe(shortSpeed);
    expect(settingValue('speed', models, selection, displayText)).toBe(fullSpeed);
    expect(composerPatch(selection)).toEqual(selection);
  }
});

it('uses infinity for persistent effort while keeping the localized accessible name and wire value', () => {
  const selection = { model: persistentAstra.model, effort: 'persistent', access: 'workspace-write' } as const;
  const models = [persistentAstra];
  const options = settingOptions('effort', models, selection);
  expect(options.slice(-2).map(option => option.value)).toEqual(['ultra', 'persistent']);
  const last = options[options.length - 1];
  for (const language of ['zh', 'en', 'ru', 'ja'] as const) {
    const translate = (key: string) => displayText(key, {}, language);
    const name = translateMessage(language, 'client.chat.persistentEffort');
    expect(translate(last.label)).toBe(name);
    expect(translate(settingShortLabel('effort', last))).toBe('∞');
    expect(mobileComposerLabels(models, selection, translate)).toEqual({
      label: 'GPT-6.3-Astra · ∞', accessibleLabel: `GPT-6.3-Astra · ${name}`, symbol: '∞',
    });
  }
});

it('switches display language without changing model, permissions or request values', () => {
  const selection = { model: "取消", effort: 'high', access: 'workspace-write', speed: 'fast' } as const;
  const model = { id: 'test', model: selection.model, displayName: "取消", supportedReasoningEfforts: [],
    isDefault: true, defaultReasoningEffort: 'high' };
  for (const language of ['zh', 'en', 'ru', 'ja'] as const) {
    setInterfaceLanguage(language);
    expect(composerPatch(selection)).toEqual(selection);
    expect(settingOptions('model', [model], selection)[0]).toEqual({ value: '取消', label: '取消' });
    expect(composerLabel([model], selection, source => displayText(source, {}, language))).toMatch(/^取消 · /);
    expect(settingValue('model', [], { ...selection, model: '' }, displayText))
      .toBe(translateMessage(language, 'client.app.syncing'));
    const literalModel = { ...model, model: 'client.git.staged', displayName: 'client.git.staged' };
    expect(settingValue('model', [literalModel], { ...selection, model: literalModel.model }, displayText))
      .toBe(literalModel.displayName);
    expect(collaborationSummary({ id: 'activity', type: 'subAgentActivity', kind: 'started' }))
      .toContain(translateMessage(language, 'client.chat.collaboration'));
    expect(collaborationSummary({ id: 'tool', type: 'collabAgentToolCall', receiverThreadIds: ['worker'] }))
      .toContain(translateMessage(language, 'client.shared.tasks'));
  }
});

it('notifies mounted consumers only when language changes and supports unsubscribe', () => {
  setInterfaceLanguage('zh');
  const changes: string[] = [];
  const unsubscribe = subscribeInterfaceLanguage(() => changes.push(getInterfaceLanguage()));
  setInterfaceLanguage('ru'); setInterfaceLanguage('ru'); setInterfaceLanguage('en');
  unsubscribe(); setInterfaceLanguage('zh');
  expect(changes).toEqual(['ru', 'en']);
  expect(['zh-CN', 'en-US', 'ru_RU', 'fr-FR'].map(systemLanguage)).toEqual(['zh', 'en', 'en', 'en']);
});
