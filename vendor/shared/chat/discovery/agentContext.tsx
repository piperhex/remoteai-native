import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { DocumentModule } from '../../conversation/discoveryDocument';
import type { LibraryList } from '../../library/actions';
import { DraftScopes } from '../../remote-chat/client/draftScopes';
import type { useDiscoveryReference } from '../DiscoveryReferences';
import { useCommittedCallback } from '../useCommittedCallback';
import type { Launcher, Point } from './launcher';
import { windowBounds, type Frame, type Size } from './windowBounds';

export const exampleKeys = {
  notes: 'client.discovery.exampleNote', boards: 'client.discovery.exampleBoard',
  'mind-map': 'client.discovery.exampleMap', workbooks: 'client.discovery.exampleWorkbook',
  presentations: 'client.discovery.examplePresentation',
} as const;

type Attach = ReturnType<typeof useDiscoveryReference<string>>['attach'];

export interface AgentDocument {
  module: DocumentModule;
  name: string;
  id?: string;
  readOnly?: boolean;
  select: string;
  createLabel: string;
  canCreate: boolean;
  create(): void;
  attach: Attach;
}

interface Scope {
  page: string;
  owner: string;
  report(message: string): void;
}

const Registration = createContext<((target: AgentDocument) => () => void) | undefined>(undefined);
interface SelectionState extends Scope {
  target?: AgentDocument;
  opened?: DocumentModule;
  setOpened(module?: DocumentModule): void;
}
const Selection = createContext<SelectionState | undefined>(undefined);

export function DiscoveryAgentProvider({ children, page, owner, report }: Scope & { children: ReactNode }) {
  const [target, select] = useState<AgentDocument>();
  const [opened, setOpened] = useState<DocumentModule>();
  const register = useMemo(() => (next: AgentDocument) => {
    select(next);
    return () => select(current => current === next ? undefined : current);
  }, [owner]);
  return <Registration.Provider value={register}>
    <Selection.Provider value={{ page, owner, report, opened, setOpened,
      target: target?.module === page ? target : undefined }}>
      {children}
    </Selection.Provider>
  </Registration.Provider>;
}

/** The slide editor owns the entire bottom edge, including its comment form. */
export function usePresentationAssistant() {
  const scope = useContext(Selection);
  if (scope?.target?.module !== 'presentations' || !scope.target.id) return;
  const open = scope.opened === 'presentations';
  return { open, toggle: () => scope.setOpened(open ? undefined : 'presentations') };
}

type AgentLibrary = Pick<LibraryList, 'active' | 'kind' | 'selected' | 'title' | 'select' | 'createLabel'
  | 'loaded' | 'busy' | 'dialog'> & { tree: Pick<LibraryList['tree'], 'create'> };

/** A retained editor publishes only its active selection. Reading the document waits for Send. */
export function useAgentDocument(list: AgentLibrary, name: string | undefined, attach: Attach, readOnly = false) {
  const register = useContext(Registration);
  const { active, kind: module, selected: id, title, select, createLabel } = list;
  const create = useCommittedCallback(list.tree.create);
  const canCreate = list.loaded && !list.busy && !list.dialog;
  useLayoutEffect(() => {
    if (!active || !register) return;
    return register({ module, name: name || title, id, select, createLabel, create, canCreate, attach, readOnly });
  }, [active, register, module, id, name, title, select, createLabel, create, canCreate, attach, readOnly]);
}

/** Resizing the note assistant shouldn't move the map assistant over the center of the canvas. */
export function useDocumentFrame(size: Size, target?: Pick<AgentDocument, 'module' | 'id'>) {
  const [frames, setFrames] = useState<Partial<Record<DocumentModule, Frame>>>({});
  const module = target?.module;
  const save = useCallback((frame: Frame) => {
    if (module) setFrames(previous => ({ ...previous, [module]: frame }));
  }, [module]);
  return { frame: windowBounds(size, module && frames[module], target?.id ? module : undefined), save };
}

export interface AgentSession {
  key: string;
  drafts: DraftScopes;
  threadId?: string;
}

/** Preserve drafts and the thread mapping for this account only. Never use a filename as an identity. */
export function useAgentWindow(host: string) {
  const scope = useContext(Selection);
  const target = scope?.target;
  const sessions = useMemo(() => new Map<string, AgentSession>(), [scope?.owner]);
  const positions = useMemo(() => new Map<string, Point>(), [scope?.owner]);
  const { opened, setOpened } = scope ?? {};
  const [retained, setRetained] = useState<{ host: string; view: { target: AgentDocument; session: AgentSession } }>();
  // Never render a previous account's conversation with new credentials, even before layout effects clear it.
  const last = retained?.host === host && sessions.has(retained.view.session.key) ? retained.view : undefined;
  const open = target && opened === target.module;
  const key = JSON.stringify([scope?.owner, host, target?.module, target?.id]);
  useLayoutEffect(() => {
    if (!open || !target?.id) return;
    const session = sessions.get(key) ?? { key, drafts: new DraftScopes() };
    sessions.set(key, session);
    setRetained({ host, view: { target, session } });
  }, [host, key, sessions, open, target]);
  useLayoutEffect(() => {
    if (scope?.page === 'browser') return;
    if (scope?.page !== opened) setOpened?.(undefined);
    // Returning from the browser registers the retained editor on its next layout effect.
    if (last && (scope?.page !== last.target.module || (target && !open && last.session.key !== key))) {
      setRetained(undefined);
    }
  }, [scope?.page, key, opened, last, open, target, setOpened]);
  const hide = useCallback(() => setOpened?.(undefined), [setOpened]);
  useLayoutEffect(() => { hide(); setRetained(undefined); }, [sessions, host, hide]);
  const visible = !!open && !!target?.id && last?.session.key === key;
  const floating = !open && !(target?.id && target.module === 'presentations');
  // A list and its editor have different controls. Keep their placements independent of file identity.
  const slot = JSON.stringify([scope?.owner, target?.module, !!target?.id]);
  const launcher: Launcher | undefined = floating && target ? {
    key: slot, editor: target.id ? target.module : undefined, saved: positions.get(slot),
    save: point => positions.set(slot, point),
  } : undefined;
  return { target, open, floating, launcher, visible, last, report: scope?.report,
    show: () => setOpened?.(target?.module), hide };
}

export type AgentWindow = ReturnType<typeof useAgentWindow>;
export type AgentView = NonNullable<AgentWindow['last']> & {
  active: boolean;
  report(message: string): void;
};
