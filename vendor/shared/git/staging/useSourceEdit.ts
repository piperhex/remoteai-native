import { useEffect, useMemo, useRef, useState } from 'react';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { EditPosition } from '../diff/editPosition';
import { sourceLines } from '../diff/folding';
import { readSource, SourceDraft, type SourceFile, type SourceTarget } from './sourceDraft';

export interface InlineEdit extends EditPosition {
  base: string;
  original: string;
  split: boolean;
}

export interface Jump {
  draft: SourceDraft;
  line: number;
  column?: number;
  path: string;
  inline?: InlineEdit;
}

/** Use one version-checked read for both expanding the diff and entering the editor. */
export function useWorkingSource(panel: RemoteGit, target: SourceTarget, enabled: boolean) {
  const { root, branch, snapshot: { head, file } } = target;
  const client = panel.client;
  const request = useMemo(() => {
    let pending: Promise<SourceFile> | undefined;
    return () => pending ??= readSource(client, { root, branch, snapshot: { head, file } });
  }, [root, branch, client, head, file.path, file.version, enabled]);
  const [result, setResult] = useState<{ request: typeof request; file: SourceFile }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void request().then(source => {
      if (active) setResult({ request, file: source });
    }).catch(() => {
      // Binary files and inaccessible sources can still be reviewed as patches.
    });
    return () => { active = false; };
  }, [enabled, request]);
  const context = async () => {
    const { text } = await request();
    return { text, lines: sourceLines(text).length };
  };
  const source = enabled && result?.request === request ? result.file : undefined;
  const create = source ? () => new SourceDraft(client, target, source) : undefined;
  return { context, create, source };
}

export function useSourceEdit(panel: RemoteGit, connected: boolean) {
  const [jump, setJump] = useState<Jump>();
  const draft = jump?.draft;
  const leaving = useRef(false);
  const returned = useRef<string>();
  useEffect(() => {
    if (jump || !returned.current || panel.busy) return;
    const path = returned.current;
    returned.current = undefined;
    if (path === panel.stagingReview?.path && panel.changes && !panel.changes.files.some(item => item.path === path)) {
      panel.setStagingReview(null);
    }
  }, [jump, panel]);
  useEffect(() => { draft?.connect(connected); }, [draft, connected]);
  useEffect(() => {
    if (!draft) return;
    const flush = () => { void draft.flush(); };
    const protect = (event: BeforeUnloadEvent) => {
      if (!draft.dirty && draft.snapshot().state !== 'saving') return;
      event.preventDefault();
      flush();
    };
    window.addEventListener('beforeunload', protect);
    window.addEventListener('blur', flush);
    return () => {
      window.removeEventListener('beforeunload', protect);
      window.removeEventListener('blur', flush);
      if (draft.snapshot().state !== 'failed') flush();
    };
  }, [draft]);

  const leave = async (next?: () => void, discard = false) => {
    if (!draft) return next?.();
    if (leaving.current) return;
    leaving.current = true;
    try {
      if (discard ? !draft.discard() : !await draft.flush()) return;
      if (draft.wrote || discard) await panel.refresh();
      if (draft.dirty) return;
      if (!next && draft.wrote) returned.current = jump.path;
      setJump(undefined);
      next?.();
    } finally {
      leaving.current = false;
    }
  };
  return { jump, setJump, leave };
}
