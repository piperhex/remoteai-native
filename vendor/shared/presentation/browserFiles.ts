import { presentationAccept, presentationMime } from '../file-preview/office/format';
import { downloadBlob } from '../remote-chat/views/fileDownloadTarget';
import { checkPresentationCopy, copyFilename, presentationIssue } from './files';

export async function pickPresentation() {
  const file = await new Promise<File | undefined>(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = presentationAccept;
    input.oncancel = () => resolve(undefined);
    input.onchange = () => resolve(input.files?.[0]);
    input.click();
  });
  if (!file) return;
  const issue = presentationIssue(file);
  if (issue) throw new Error(issue);
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

export async function savePresentationCopy(name: string, bytes: Uint8Array) {
  checkPresentationCopy(bytes);
  const file = new Blob([bytes.slice().buffer], { type: presentationMime });
  downloadBlob(file, copyFilename(name));
  return true;
}
