import { createContext, useContext } from 'react';

export interface GitHost {
  copy: (text: string) => Promise<void>;
  savePatch: (text: string) => Promise<void>;
  loadPatch?: () => Promise<string | null>;
}

export const GitHostContext = createContext<GitHost>({
  copy: text => navigator.clipboard.writeText(text),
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
