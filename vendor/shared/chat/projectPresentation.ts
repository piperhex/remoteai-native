import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isPresentation } from '../file-preview/office/format';
import { projectDisplayPath, projectIdentity } from './projectPaths';
import type { WorkspaceLauncher } from './workspaceLaunchers';

const drive = /^[a-z]:\//i;
const slash = (path: string) => path.replaceAll('\\', '/');

/** Only route links inside the selected project. The file service also checks the canonical target. */
export function projectPresentationPath(cwd: string, path: string) {
  if (!cwd || !isPresentation(path) || /[\x00-\x1f?]/.test(path)) return;
  const directory = projectDisplayPath(cwd);
  const root = slash(directory).replace(/\/+$/, '');
  const windows = drive.test(slash(directory));
  if (!windows && !/^\/(?!\/)/.test(directory)) return;
  const target = slash(path);
  if (target.startsWith('//') || target.replace(drive, '').includes(':')) return;
  const absolute = target.startsWith('/') || drive.test(target);
  if (absolute && windows !== drive.test(target)) return;
  const prefix = root + '/';
  if (absolute && projectIdentity(target.slice(0, prefix.length)) !== projectIdentity(prefix)) return;
  const relative = absolute ? target.slice(prefix.length) : target;
  const parts = relative.split('/').filter(part => part && part !== '.');
  if (!parts.length || parts.includes('..')) return;
  const full = [root, ...parts].join('/');
  return windows && directory.includes('\\') ? full.replaceAll('/', '\\') : full;
}

interface Request { cwd: string; path: string }

/** A request survives lazy loading of the file drawer and is consumed once by the matching project. */
export function usePresentationLinks(files: WorkspaceLauncher | undefined) {
  const [request, setRequest] = useState<Request>();
  const pending = useRef<Request | undefined>(undefined);
  useEffect(() => {
    if (pending.current && pending.current.cwd !== files?.cwd) {
      pending.current = undefined;
      setRequest(undefined);
    }
  }, [files?.cwd]);
  const canOpen = useCallback((path: string) =>
    Boolean(files?.enabled && files.cwd && projectPresentationPath(files.cwd, path)), [files]);
  const open = useCallback((path: string) => {
    if (!files?.enabled || !files.cwd) return false;
    const resolved = projectPresentationPath(files.cwd, path);
    if (!resolved) return false;
    pending.current = { cwd: files.cwd, path: resolved };
    setRequest(pending.current);
    files.open();
    return true;
  }, [files]);
  // The document store can synchronously notify subscribers before React commits the state change.
  const claim = useCallback((next: Request) => {
    if (pending.current !== next) return false;
    pending.current = undefined;
    setRequest(undefined);
    return true;
  }, []);
  return useMemo(() => ({ request, canOpen, open, claim }), [request, canOpen, open, claim]);
}

export const PresentationLinks = createContext<ReturnType<typeof usePresentationLinks> | null>(null);

export function usePresentationLinksContext() {
  return useContext(PresentationLinks);
}

export function usePresentationRequest(cwd: string, ready: boolean, open: (path: string) => void) {
  const links = usePresentationLinksContext();
  useEffect(() => {
    if (!ready || !links?.request || links.request.cwd !== cwd) return;
    if (links.claim(links.request)) open(links.request.path);
  }, [links, ready, cwd, open]);
}
