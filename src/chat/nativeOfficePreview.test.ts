import { expect, it, vi } from 'vitest';
import { handleBrowserRequest } from '../../vendor/shared/project-browser/nativeBridge';
import type { ProjectBrowserClient } from '../../vendor/shared/project-browser/protocol';

it('limits Office reads to supported project files and packaged renderer names', async () => {
  const officeScript = vi.fn(async () => 'packaged script');
  const transfer = { open: vi.fn(), close: vi.fn(), read: vi.fn(), browse: vi.fn() };
  const client: ProjectBrowserClient = { list: vi.fn(), read: vi.fn(), save: vi.fn(), mutate: vi.fn(), transfer };
  const send = (action: string, body: object) => handleBrowserRequest(JSON.stringify({ id: 1,
    type: 'request', action, body }), { cwd: '/project', connected: true, client, officeScript });
  const token = '11111111-1111-4111-8111-111111111111';
  for (const path of ['/project/../other/a.docx', '/other/a.pptx', '/project/a.doc', '/project/a.pptm']) {
    expect((await send('previewOffice', { path, token }))?.error).toBeTruthy();
  }
  expect(transfer.open).not.toHaveBeenCalled();
  expect((await send('officeScript', { format: '../file' }))?.error).toBeTruthy();
  expect(officeScript).not.toHaveBeenCalled();
  expect((await send('officeScript', { format: 'pptx' }))?.data).toBe('packaged script');
  expect((await send('officeScript', { format: 'presentation' }))?.data).toBe('packaged script');
  // A supported legacy deck reaches the scoped transfer even when the fixture has no bytes.
  await send('previewOffice', { path: '/project/a.PPT', token });
  expect(transfer.open).toHaveBeenCalledOnce();
});
