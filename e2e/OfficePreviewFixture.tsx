import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import BlobUtil from 'react-native-blob-util';
import { fromByteArray, toByteArray } from 'base64-js';
import { ProjectBrowser } from '../src/chat/ProjectBrowser';
import type { ProjectBrowserClient } from '../vendor/shared/project-browser/protocol';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';

const cwd = 'C:/field-review';
const names = ['field-notes.docx', 'milestones.pptx'];
const handles = new Map<string, Uint8Array>();
setInterfaceLanguage('zh');

async function read(path: string) {
  const name = names.find(candidate => path === `${cwd}/${candidate}`);
  if (!name) throw new Error('Unknown fixture');
  const data = await BlobUtil.fs.readFile(`${BlobUtil.fs.dirs.SDCardDir}/${name}`, 'base64');
  return { name, bytes: toByteArray(data) };
}

const client: ProjectBrowserClient = {
  previewMode: 'direct',
  list: async () => ({ directory: cwd, parent: null, truncated: false,
    entries: names.map(name => ({ name, directory: false, path: `${cwd}/${name}` })) }),
  read: async ({ path }) => ({ path, size: (await read(path)).bytes.length,
    revision: 'fixture', kind: 'binary', readOnly: true }),
  save: async () => { throw new Error('Read-only fixture'); },
  mutate: async () => { throw new Error('Read-only fixture'); },
  transfer: {
    open: async options => {
      if (options.scope !== 'project') throw new Error('Invalid fixture scope');
      const { name, bytes } = await read(options.path);
      handles.set(options.transferId, bytes);
      return { id: options.transferId, name, size: bytes.length, mimeType: 'application/octet-stream' };
    },
    read: async ({ id, offset, length }) => ({
      offset, data: fromByteArray(handles.get(id)!.subarray(offset, offset + length)),
    }),
    close: async (_, id) => { handles.delete(id); },
    browse: async () => ({ directory: cwd, parent: null, truncated: false, entries: [] }),
  },
};

function Fixture() {
  return <SafeAreaProvider><ProjectBrowser client={client} cwd={cwd} connected active
    host={{ copyPath: async () => {} }} onClose={() => {}} /></SafeAreaProvider>;
}
registerRootComponent(Fixture);
