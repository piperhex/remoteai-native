import { createContext, useContext } from 'react';
import { copyText } from '../../clipboard';
import type { LogOptions } from '../timeline/logOptions';

export interface GitHost {
  logOptions?: LogOptions;
  saveLogOptions?: (options: LogOptions) => void;
  copy: (text: string) => Promise<void>;
  savePatch: (text: string) => Promise<void>;
  loadPatch?: () => Promise<string | null>;
}

export const GitHostContext = createContext<GitHost>({
  copy: copyText,
  async savePatch(text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/x-patch;charset=utf-8' }));
    const link = document.createElement('a');
    link.download = 'changes.patch';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  },
});

export const useGitHost = () => useContext(GitHostContext);
