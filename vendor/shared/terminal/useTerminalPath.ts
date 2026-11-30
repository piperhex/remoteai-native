import { useCallback, useEffect, useRef, useState } from 'react';
import { terminalPathDirectory, type TerminalFiles } from './pathFiles';

export function useTerminalPath(files: TerminalFiles | undefined, active: boolean) {
  const [directory, setDirectory] = useState('');
  const [directories, setDirectories] = useState<string[]>([]);
  const [opened, setOpened] = useState(0);
  const [error, setError] = useState('');
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, [files, active]);
  const open = useCallback((path: string) => {
    if (!files || !active) return;
    const id = ++request.current;
    setError('');
    void terminalPathDirectory(files, path).then(value => {
      if (request.current !== id) return;
      setDirectory(value); setOpened(id);
      setDirectories(previous => previous.includes(value) ? previous : [...previous, value]);
    }).catch(() => {
      if (request.current === id) setError('client.projectExplorer.loadError');
    });
  }, [files, active]);
  const close = useCallback(() => { request.current++; setDirectory(''); }, []);
  return { directory, directories, opened, error, open, close };
}
