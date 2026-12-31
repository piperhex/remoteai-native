import { expect, it } from 'vitest';
import { parseMarkdown, renderMathParagraph, type MarkdownNode } from './markdownTree';
import { answer } from '../../vendor/shared/chat/lineBreakFixture.json';
import { localImageSource } from '../../vendor/shared/chat/imageSources';
import { parseFileReference } from '../../vendor/shared/chat/fileReference';

function descendants(nodes: MarkdownNode[]): MarkdownNode[] {
  return nodes.flatMap((node) => [node, ...descendants(node.children)]);
}

it('renders Codex output citations as ordinary file links, preserving the complete host path', () => {
  const filename = '月度绩效系数打分表（2025版） -12月.xlsx';
  const path = `D:/项目资料/周报/1.绩效/${filename}`;
  const citation = `:codex-file-citation{path="${path}" artifact_kind="workbook" purpose="output"}`;
  const code = String.raw`:codex-file-citation{path="C:\项目\文件 [1].ts:12:3"}`;
  const reply = (text: string) => descendants(parseMarkdown(text, false, { fileCitations: true }));
  const nodes = reply(`已生成!${citation}。\n\n参考 ${code}。`);
  expect(nodes.some(node => node.token.type === 'image')).toBe(false);
  expect(nodes.some(node => node.token.content === '已生成!')).toBe(true);
  const links = nodes.filter(node => node.token.type === 'link_open');
  expect(links.map(node => node.children.map(child => child.token.content).join('')))
    .toEqual([filename, '文件 [1].ts']);
  expect(links.map(node => parseFileReference(String(node.token.attrGet('href')))))
    .toEqual([{ path }, { path: String.raw`C:\项目\文件 [1].ts`, line: 12, column: 3 }]);
  for (const text of ['`' + citation + '`', citation.slice(0, -1), ':codex-file-citation{path="javascript:alert(1)"}']) {
    expect(reply(text).some(node => node.token.type === 'link_open')).toBe(false);
  }
  expect(descendants(parseMarkdown(citation)).some(node => node.token.type === 'link_open')).toBe(false);
});

it('links presentation files in prose and inline code without nesting links or changing fenced examples', () => {
  const nodes = descendants(parseMarkdown('演示文稿：项目.pptx、`C:/docs/First Draft.ppt`'
    + ' [label.pptx](./other.pptx) https://files.test/deck.pptx\n\n~~~\n./code.pptx\n~~~'));
  const links = nodes.filter(node => node.token.type === 'link_open');
  expect(links.map(node => node.token.attrGet('href'))).toEqual([
    '项目.pptx', 'C:/docs/First Draft.ppt', './other.pptx', 'https://files.test/deck.pptx',
  ]);
  expect(links[1].children[0].token.type).toBe('code_inline');
});

it('resolves Windows screenshots in native Markdown tables to readable image paths', () => {
  const directory = 'F:/projects/codex-switch/.codex-tmp/lightning-vm';
  const paths = ['normal', 'fast', 'ultrafast'].map(mode => `${directory}/lightning-${mode}.jpg`);
  const text = '| 普通模式 | 快速模式 | Ultrafast |\n|---|---|---|\n'
    + `| ${paths.map(path => `![截图](/${path})`).join(' | ')} |`;
  const images = descendants(parseMarkdown(text)).filter(node => node.token.type === 'image');
  expect(images.map(node => localImageSource(String(node.token.attrGet('src') ?? '')))).toEqual(paths);
});

it('passes generated Antigravity URLs intact to the host image loader', () => {
  const url = 'file:///C:/Agent%20Hub/%E6%B5%8B%E8%AF%95/generated_images/antigravity/preview.png';
  const nodes = descendants(parseMarkdown(`![Antigravity](${url})`));
  const image = nodes.find(node => node.token.type === 'image');
  expect(localImageSource(String(image?.token.attrGet('src')))).toBe(url);
});

it('keeps each answer line when native paragraphs use the HTML renderer', () => {
  const nodes = parseMarkdown(answer);
  expect(renderMathParagraph(nodes[0].children[0].children).split('<br>\n')).toEqual(answer.split('\n'));
});

it('renders soft and hard breaks once in paragraphs containing formulas', () => {
  const nodes = parseMarkdown('第一行 $x$\n第二行  \n第三行\\\n第四行');
  const markup = renderMathParagraph(nodes[0].children[0].children);
  expect(markup.match(/<br>/g)).toHaveLength(3);
  expect(markup).toContain('katex');
});

it('keeps nested task states without showing their Markdown markers', () => {
  const nodes = descendants(parseMarkdown('- [x] **完成**\n  - [ ] 待办\n- 普通条目\n- [X] done\n- [x]without-space'));
  const items = nodes.filter((node) => node.token.type === 'list_item_open');
  expect(items.map((node) => node.task)).toEqual([true, false, undefined, true, undefined]);
  const text = nodes.filter((node) => node.token.type === 'text').map((node) => node.token.content).join('');
  expect(text).toBe('完成待办普通条目done[x]without-space');
});

it('retains heading levels, strikethrough, aligned table headers and explicit line breaks', () => {
  const nodes = descendants(parseMarkdown('# 大标题\n\n### 小标题\n\n~~旧值~~\n新值  \n换行\n\n'
    + '| 名称 | 数量 |\n| :--- | ---: |\n| 测试 | 2 |'));
  expect(nodes.filter((node) => node.token.type === 'heading_open').map((node) => node.token.tag))
    .toEqual(['h1', 'h3']);
  expect(nodes.map((node) => node.token.type)).toEqual(expect.arrayContaining(['s_open', 'softbreak', 'hardbreak']));
  expect(nodes.filter((node) => node.token.type === 'th_open').map((node) => node.token.attrGet('style')))
    .toEqual(['text-align:left', 'text-align:right']);
});

it('keeps safe auto-links and local file links while rejecting executable destinations', () => {
  const nodes = descendants(parseMarkdown('https://example.com [源码](<F:/demo/file.ts:12>) '
    + '[恶意](javascript:alert(1)) ![图片](data:image/png;base64,AAAA)'));
  expect(nodes.filter((node) => node.token.type === 'link_open').map((node) => node.token.attrGet('href')))
    .toEqual(['https://example.com', 'F:/demo/file.ts:12']);
  expect(nodes.find((node) => node.token.type === 'image')?.token.attrGet('src')).toBe('data:image/png;base64,AAAA');
});

it('preserves an entire large fenced block and formatting after the old preview boundary', () => {
  const code = 'const value = "完整文本";\n'.repeat(1_500);
  const nodes = parseMarkdown(`\`\`\`typescript\n${code}\`\`\`\n\n## 后续内容`);
  expect(nodes[0].token.content).toBe(code);
  expect(nodes[1].token.tag).toBe('h2');
});

it('discards raw HTML like the desktop renderer while retaining inline text and code', () => {
  const nodes = descendants(parseMarkdown('Hello <b>world</b> `<b>code</b>`\n\n<script>alert(1)</script>'));
  expect(nodes.some((node) => node.token.type.startsWith('html'))).toBe(false);
  expect(nodes.filter((node) => ['text', 'code_inline'].includes(node.token.type))
    .map((node) => node.token.content).join('')).toBe('Hello world <b>code</b>');
});
