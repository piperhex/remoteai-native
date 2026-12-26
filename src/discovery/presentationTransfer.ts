import { fromByteArray, toByteArray } from 'base64-js';
import { readOfficeScript } from '../chat/officeScript';
import { openPresentationCopy } from './presentationFiles';
import { checkPresentationCopy, copyFilename, presentationIssue, type PresentationFile }
  from '../../vendor/shared/presentation/files';
import { presentationChunkBytes as chunkSize } from '../../vendor/shared/presentation/nativeProtocol';
import { DownloadCancelled, validateChunk, type DownloadTarget } from '../../vendor/shared/remote-chat/fileDownload';

export type InitialPresentation = { name: string; bytes: Uint8Array | null };
export type SavePresentation = (name: string, bytes: Uint8Array) => Promise<boolean>;
type Output = PresentationFile & { offset: number } & (
  | { type: 'write'; target: DownloadTarget }
  | { type: 'store'; bytes: Uint8Array; save: SavePresentation }
);
const invalid = 'client.presentations.invalid';

function validatePacket(message: Record<string, unknown>) {
  const { name, size, offset, data } = message;
  if (typeof name !== 'string' || name.length > 255 || name !== copyFilename(name)
    || typeof size !== 'number' || presentationIssue({ name, size })
    || typeof offset !== 'number' || typeof data !== 'string') throw new Error(invalid);
  const length = Math.min(chunkSize, size - offset);
  if (!Number.isSafeInteger(offset) || offset < 0 || length <= 0) throw new Error(invalid);
  validateChunk({ offset, data }, offset, length);
  if (offset === 0) checkPresentationCopy(toByteArray(data.slice(0, 8)));
  return { name, size, offset, data, length };
}

/** Only the host can select a file. Conversation attachments never receive a library save callback. */
export class PresentationTransfer {
  private position?: number;
  private output?: Output;
  private busy = false;
  private closed = false;

  constructor(private readonly initial: InitialPresentation, private readonly save?: SavePresentation) {}

  private async clear() {
    const { output } = this;
    this.output = undefined;
    this.position = undefined;
    if (output?.type === 'write') await output.target.dispose();
  }

  async dispose() {
    this.closed = true;
    if (!this.busy) await this.clear();
  }

  async run(message: Record<string, unknown>) {
    if (this.busy || this.closed) throw new Error(invalid);
    this.busy = true;
    try {
      switch (message.type) {
        case 'initial': return await this.open();
        case 'read': return this.read(message.offset);
        case 'store': case 'write': return await this.write(message.type, message);
        case 'script': return await readOfficeScript('presentation');
        default: throw new Error(invalid);
      }
    } catch (error) {
      await this.clear();
      if (error instanceof DownloadCancelled) return false;
      throw error;
    } finally {
      this.busy = false;
      if (this.closed) await this.clear();
    }
  }

  private async open() {
    await this.clear();
    const { name, bytes } = this.initial;
    if (bytes === null && this.save && /\.pptx$/i.test(name)) return { name, size: 0 };
    const file = { name, size: bytes?.length ?? 0 };
    const issue = presentationIssue(file);
    if (issue) throw new Error(issue);
    this.position = 0;
    return file;
  }

  private read(offset: unknown) {
    const { bytes } = this.initial;
    if (!bytes || typeof offset !== 'number' || this.position !== offset) throw new Error(invalid);
    const end = Math.min(offset + chunkSize, bytes.length);
    this.position = end < bytes.length ? end : undefined;
    return fromByteArray(bytes.subarray(offset, end));
  }

  private async start(type: Output['type'], name: string, size: number): Promise<Output> {
    await this.clear();
    if (type === 'write') return { type, name, size, offset: 0, target: await openPresentationCopy(name, size) };
    if (!this.save) throw new Error(invalid);
    return { type, name, size, offset: 0, bytes: new Uint8Array(size), save: this.save };
  }

  private async write(type: Output['type'], message: Record<string, unknown>) {
    const { name, size, offset, data, length } = validatePacket(message);
    if (offset === 0) this.output = await this.start(type, name, size);
    const output = this.output;
    if (!output || output.type !== type || output.name !== name || output.size !== size || output.offset !== offset) {
      throw new Error(invalid);
    }
    if (output.type === 'store') output.bytes.set(toByteArray(data), offset);
    else await output.target.write(data);
    output.offset += length;
    if (this.closed) return false;
    if (output.offset < size) return true;
    if (output.type === 'store') {
      this.output = undefined;
      return output.save(name, output.bytes);
    }
    await output.target.finish();
    await this.clear();
    return true;
  }
}
