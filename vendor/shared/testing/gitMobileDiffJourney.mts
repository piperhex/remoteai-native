import { expect, type Page, type Locator } from '@playwright/test';

interface Host {
  page: Page; diff: Locator; prefix: string;
  tap: (target: Locator) => Promise<void>;
  shot: (name: string) => Promise<void>;
}

/** Exercise the same Git viewer with touch input on Android and mobile Web. */
export async function mobileDiffJourney({ page, diff, tap, shot, prefix }: Host) {
  const button = (name: string) => diff.getByRole('button', { name, exact: true });
  const pane = diff.locator('[data-side="unified"]');
  const position = diff.locator('.git-diff-position');
  const target = pane.locator('[data-line="99976"]');
  await expect(position).toHaveText('1 / 5');
  await tap(button('保留空白'));
  await tap(page.getByRole('menuitem', { name: '忽略空白', exact: true }));
  await expect(position).toHaveText('1 / 2');
  const toolbar = diff.locator('.git-diff-toolbar');
  await tap(toolbar.getByRole('button', { name: '展开未修改的行', exact: true }));
  await expect(button('折叠未修改的行')).toBeVisible();
  await expect(pane.locator('[data-line="11"]')).toContainText('first = 10');
  await shot('100k-ignored-start');
  await tap(button('下一处改动'));
  await expect(position).toHaveText('2 / 2');
  await expect(target).toBeInViewport();
  await expect(target).toContainText('last = 22');
  await expect(diff.getByRole('alert')).toHaveCount(0);
  await expect(pane.locator('[data-line="11"]')).toHaveCount(0);
  const rows = await pane.locator('.git-diff-line').count();
  expect(rows).toBeLessThan(100);
  console.log('100k rows', prefix, rows);
  await shot('100k-ignored-tail');
  await tap(button('上一处改动'));
  await expect(pane.locator('[data-line="11"]')).toBeInViewport();
  await tap(button('忽略空白'));
  await tap(page.getByRole('menuitem', { name: '保留空白', exact: true }));
  await expect(position).toHaveText('1 / 5');
  await tap(toolbar.getByRole('button', { name: '展开未修改的行', exact: true }));
  await expect(button('折叠未修改的行')).toBeVisible();
  for (let step = 0; step < 3; step++) await tap(button('下一处改动'));
  await expect(position).toHaveText('4 / 5');
  await expect(target).toBeInViewport();
  await tap(target.getByRole('checkbox'));
  await expect(target.getByRole('checkbox')).toBeChecked();
  await shot('100k-selected');
  await tap(button('暂存所选行'));
  await expect(diff).toBeHidden();
}

interface BlameHost extends Omit<Host, 'prefix'> {
  hold: (target: Locator) => Promise<void>;
  back: () => Promise<void>;
}

/** Drive the same line-number gestures on a real Android WebView and mobile Chromium. */
export async function mobileBlameJourney({ page, diff, tap, hold, shot, back }: BlameHost) {
  const menu = page.locator('.git-diff-blame-popup:visible');
  const action = (name = '显示 Git Blame') => menu.getByRole('menuitem', { name });
  const row = (pane: Locator, line: number) => pane.locator('[data-blame-line="' + line + '"]');
  const number = (pane: Locator, line: number) => row(pane, line).locator('.git-diff-number:not(:empty)').last();
  const annotation = (pane: Locator, line: number) => row(pane, line).locator('.git-diff-blame');
  const pane = diff.locator('[data-side="unified"]');
  const after = pane.locator('[data-kind="add"]');
  const before = pane.locator('[data-kind="remove"]');
  await hold(number(after, 6));
  await expect(menu).toContainText('未提交');
  await expect(diff.locator('.git-diff-edit')).toHaveCount(0);
  await tap(action());
  await expect(menu).toHaveCount(0);
  await expect(annotation(before, 6)).toContainText('Alex Chen');
  await expect(annotation(after, 6)).toHaveText('未提交');
  await expect(diff.locator('.git-diff-actions')).toContainText('已选 0 行');
  await shot('unified');
  await tap(annotation(before, 6));
  await expect(menu).toContainText('2026-12-18 09:15 -0400');
  await expect(menu).toBeInViewport({ ratio: .99 });
  await shot('touch-details');
  await tap(action('关闭 Git Blame 批注'));
  await expect(menu).toHaveCount(0);
  await expect(diff.locator('.git-diff-blame')).toHaveCount(0);
  await tap(diff.getByRole('button', { name: '统一', exact: true }));
  await tap(page.getByRole('menuitem', { name: '并排', exact: true }));
  const left = diff.locator('[data-side="left"]');
  await hold(number(left, 3));
  await expect(menu).toContainText('林月');
  await expect(menu).toContainText('2026-10-04 16:30 +0800');
  await shot('touch-menu');
  await tap(action());
  await expect(menu).toHaveCount(0);
  await expect(annotation(left, 3)).toContainText('林月');
  await shot('touch-split');
  await hold(annotation(left, 3));
  await expect(action('关闭 Git Blame 批注')).toBeVisible();
  await back();
  await expect(menu).toHaveCount(0);
  await expect(diff).toBeVisible();
}
