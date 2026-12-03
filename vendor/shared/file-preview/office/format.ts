export type OfficeFormat = 'docx' | 'pptx';

export function officeFormat(path: string): OfficeFormat | undefined {
  const extension = /\.([^./\\]+)$/.exec(path)?.[1].toLowerCase();
  return extension === 'docx' || extension === 'pptx' ? extension : undefined;
}
