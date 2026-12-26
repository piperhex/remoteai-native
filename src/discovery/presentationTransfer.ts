import { fromByteArray, toByteArray } from 'base64-js';
import { readOfficeScript } from '../chat/officeScript';
import { openPresentationCopy, pickPresentation } from './presentationFiles';
import { checkPresentationCopy, copyFilename, presentationIssue, type PresentationFile }
  from '../../vendor/shared/presentation/files';
import { presentationChunkBytes as chunkSize } from '../../vendor/shared/presentation/nativeProtocol';
import { DownloadCancelled, validateChunk, type DownloadTarget } from '../../vendor/shared/remote-chat/fileDownload';

export type InitialPresentation = { name: string; bytes: Uint8Array };
type Reader = NonNullable<Awaited<ReturnType<typeof pickPresentation>>>;
type Output = PresentationFile & { offset: number; target: DownloadTarget };
const invalid = 'client.presentations.invalid';

function initialReader({ name, bytes }: InitialPresentation): Reader {
  return { name, size: bytes.length, dispose: async () => {},
    read: async (offset, length) => fromByteArray(bytes.subarray(offset, offset + length)) };
}

/** One picked file or one staged download at a time. A WebView never provides a filesystem path. */
export class PresentationTransfer {
  private input?: Reader;
  private position = 0;
  private output?: Output;
  private busy = false;
  private closed = false;

  constructor(private readonly initial?: InitialPresentation) {}

  private async clear() {
    const { input, output } = this;
    this.input = this.output = undefined;
    this.position = 0;
    await Promise.all([input?.dispose(), output?.target.dispose()]);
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
        case 'initial': case 'pick': return await this.open(message.type);
        case 'read': return await this.read(message.offset);
        case 'write': return await this.write(message);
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

  private async open(type: 'initial' | 'pick') {
    await this.clear();
    if (type === 'initial' && this.initial) this.input = initialReader(this.initial);
    else if (type === 'pick' && !this.initial) this.input = await pickPresentation();
    else throw new Error(invalid);
    if (!this.input) return;
    const issue = presentationIssue(this.input);
    if (issue) throw new Error(issue);
    return { name: this.input.name, size: this.input.size };
  }

  private async read(offset: unknown) {
    if (!this.input || this.position !== offset) throw new Error(invalid);
    const length = Math.min(chunkSize, this.input.size - this.position);
    const data = await this.input.read(this.position, length);
    validateChunk({ data, offset: this.position }, this.position, length);
    this.position += length;
    if (this.position === this.input.size) await this.clear();
    return data;
  }

  private async write(message: Record<string, unknown>) {
    const { name, size, offset, data } = message;
    if (typeof name !== 'string' || name.length > 255 || name !== copyFilename(name)
      || typeof size !== 'number' || presentationIssue({ name, size })
      || typeof offset !== 'number' || typeof data !== 'string') throw new Error(invalid);
    const length = Math.min(chunkSize, size - offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || length <= 0) throw new Error(invalid);
    validateChunk({ offset, data }, offset, length);
    if (offset === 0) {
      checkPresentationCopy(toByteArray(data.slice(0, 8)));
      await this.clear();
      this.output = { name, size, offset, target: await openPresentationCopy(name, size) };
    }
    const output = this.output;
    if (!output || output.name !== name || output.size !== size || output.offset !== offset) throw new Error(invalid);
    await output.target.write(data);
    output.offset += length;
    if (output.offset === size && !this.closed) {
      await output.target.finish();
      await this.clear();
    }
    return true;
  }
}
