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
