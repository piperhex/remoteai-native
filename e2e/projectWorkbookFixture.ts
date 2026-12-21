import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { toByteArray } from 'base64-js';
import { Asset } from 'expo-asset';
import { EncodingType, readAsStringAsync } from 'expo-file-system';
import { browserRequest, browserRoot } from '../vendor/apps/desktop/e2e/project-browser-fixture';
import { createProjectBrowserClient } from '../vendor/shared/project-browser/protocol';

/** Retain the edited package in memory so reopening exercises the actual native WebView and bridge. */
export function workbookFixtureClient() {
  const client = createProjectBrowserClient(browserRequest);
  const { list, read } = client;
  const name = '区域销售.xlsx';
  const path = browserRoot + '/' + name;
  let data: string | undefined;
  const metadata = (encoded: string) => {
    const bytes = toByteArray(encoded);
    return { path, kind: 'workbook' as const, size: bytes.length,
      revision: bytesToHex(sha256(bytes)), readOnly: false };
  };
  client.list = async (cwd, directory, query) => {
    const result = await list(cwd, directory, query);
    if (!query && (!directory || directory === browserRoot)) {
      result.entries.push({ name, path, directory: false });
    }
    return result;
  };
  client.read = async (target, signal) => {
    if (target.path !== path) return read(target, signal);
    if (!data) {
      const asset = Asset.fromModule(require('../vendor/apps/desktop/e2e/fixtures/regional-sales.xlsx'));
      await asset.downloadAsync();
      data = await readAsStringAsync(asset.localUri!, { encoding: EncodingType.Base64 });
    }
    return { ...metadata(data), workbookData: data };
  };
  client.saveWorkbook = async target => {
    if (target.path !== path || !data || metadata(data).revision !== target.revision) throw new Error('conflict');
    data = target.workbookData;
    return metadata(data);
  };
  return client;
}
