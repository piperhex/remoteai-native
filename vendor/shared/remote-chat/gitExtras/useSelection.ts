import { useEffect, useState } from 'react';
import type { GitChange, GitCommitRequest, GitReviewScope } from '../gitTypes';
import type { CommitPart, CommitSelection } from './staging';

type File = GitCommitRequest['files'][number];
type Stored = { version: string; part: CommitPart };
type Review = { path: string; scope: GitReviewScope };

export function useSelection(scope: object, selected: Record<string, string>) {
  const [options, setOptions] = useState<Omit<CommitSelection, 'parts'>>({});
  const [review, setReview] = useState<Review | null>(null);
  const [parts, setParts] = useState<Map<string, Stored>>(new Map());
  const reset = () => { setParts(new Map()); setOptions({}); setReview(null); };

  useEffect(reset, [scope]);
  useEffect(() => {
    setParts(items => {
      if (!items.size) return items;
      const kept = new Map([...items].filter(([path, value]) => selected[path] === value.version));
      return kept.size === items.size ? items : kept;
    });
  }, [selected]);

  const setPart = (file: GitChange, part?: CommitPart) => setParts(current => {
    const next = new Map(current);
    if (part) next.set(file.path, { version: file.version, part });
    else next.delete(file.path);
    return next;
  });
  const activePart = (file: File) => {
    const stored = parts.get(file.path);
    return stored && stored.version === file.version ? stored.part : undefined;
  };
  const fileSelection = (files: File[]): CommitSelection => {
    const included = files.map(activePart).filter((part): part is CommitPart => Boolean(part));
    return included.length ? { parts: included } : {};
  };
  return {
    commitOptions: options, setCommitOptions: setOptions, activePart, setPart, fileSelection,
    stagingReview: review, setStagingReview: setReview, resetSelection: reset,
    clearParts: () => setParts(new Map()),
  };
}
