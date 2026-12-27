import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import shared from '../plugins/withSharedBundleInputs.cjs';

it('includes notices from dependencies that publish lowercase license filenames', () => {
  const document = readFileSync(new URL('../assets/git.html', import.meta.url), 'utf8');
  const notices = document.slice(0, document.indexOf('-->'));
  for (const name of ['deepmerge', 'devlop', 'lowlight', 'screenfull']) {
    expect(notices).toContain(`\n${name}\n`);
  }
});

it('watches the generated Git document in fresh and previously generated Android projects', () => {
  const generated = shared.addSharedBundleInputs('android {}');
  expect(generated).toContain('../assets/git.html');
  expect(generated).toContain('gitWebviewDocument');
  expect(generated).toContain('sharedChatSources');
  expect(shared.addSharedBundleInputs(generated)).toEqual(generated);
  const previous = generated.slice(0, generated.indexOf('// The offline Git document'));
  const migrated = shared.addSharedBundleInputs(previous);
  expect(migrated.match(/gitWebviewDocument/g)).toHaveLength(1);
  expect(migrated.match(/sharedChatSources/g)).toHaveLength(1);
});
