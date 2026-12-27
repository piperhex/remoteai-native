import { Compartment, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ChevronDown, ChevronUp, Copy, Undo2, X } from 'lucide-react';
import { interpolate } from '@remoteai/i18n';
import { copyText } from '../clipboard';
import { remoteErrorText } from '../localization/errors';
import type { BrowserTranslate } from './ProjectTree';
import type { FileTimeline } from './fileHistory';
import { lineChanges, restoreChanges, type ChangeSnapshot } from './lineChanges';
import { useTimelineRead } from '../git/timeline/useTimelineRead';

type View = MutableRefObject<EditorView | undefined>;

export function useEditorChanges(view: View, project: FileTimeline | undefined, path: string) {
  const [enabled, setEnabled] = useState(false);
  const [snapshot, setSnapshot] = useState<ChangeSnapshot>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const compartment = useRef(new Compartment());
  const result = useTimelineRead(project?.client, project?.cwd ?? '',
    enabled ? { action: 'fileHistory', path, skip: 0, baseline: true } : undefined, 'fileHistory');
  const baseline = result.data?.baseline;
  const toggle = () => { setEnabled(value => !value); setIndex(0); setError(''); };
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    setSnapshot(undefined);
    const slot = compartment.current;
    const extension = enabled && baseline != null ? lineChanges(baseline, setSnapshot) : [];
    editor.dispatch({ effects: slot.get(editor.state) === undefined
      ? StateEffect.appendConfig.of(slot.of(extension)) : slot.reconfigure(extension) });
  }, [view, enabled, baseline]);
  const total = snapshot?.chunks.length ?? 0;
  const current = total ? Math.min(index, total - 1) : 0;
  const chunk = snapshot?.chunks[current];
  const original = chunk && snapshot?.original.sliceString(chunk.fromA, chunk.endA);
  const select = (index: number) => {
    const next = snapshot?.chunks[index];
    const editor = view.current;
    if (!next || !editor) return;
    setIndex(index);
    editor.dispatch({ effects: EditorView.scrollIntoView(Math.min(next.fromB, editor.state.doc.length),
      { y: 'center' }) });
  };
  const revert = async () => {
    if (!project || !result.data || !snapshot || !chunk || busy) return;
    setBusy(true); setError('');
    try {
      const currentHead = await project.client(project.cwd, {
        action: 'fileHistory', path, skip: 0, baseline: true, head: result.data.head,
      });
      const editor = view.current;
      if (!editor || editor.state.readOnly || editor.state.doc !== snapshot.doc
        || currentHead.kind !== 'fileHistory' || currentHead.baseline !== baseline) {
        throw new Error('client.gitBlame.changed');
      }
      editor.dispatch({ changes: restoreChanges(snapshot.original, chunk),
        annotations: Transaction.userEvent.of('input.git'), scrollIntoView: true });
      editor.focus();
    } catch (error) { setError(remoteErrorText(error)); }
    finally { setBusy(false); }
  };
  return { enabled, toggle, busy, error, result, total, current, original, select, revert };
}

export function EditorChanges({ model, readOnly, t }: {
  model: ReturnType<typeof useEditorChanges>; readOnly: boolean; t: BrowserTranslate;
}) {
  const [notice, setNotice] = useState('');
  const { total, current, result, original, busy } = model;
  const copy = async () => {
    try { await copyText(original ?? ''); setNotice(t('client.gitTimeline.sourceCopied')); }
    catch { setNotice(t('client.gitTimeline.copyFailed')); }
  };
  useEffect(() => { setNotice(''); }, [current, original]);
  const summary = total ? interpolate(t('client.gitTimeline.changeCount'), { current: current + 1, count: total })
    : result.data?.baseline == null ? t('client.gitTimeline.lineUnavailable') : t('client.gitTimeline.noLineChanges');
  return <div className="pf-previous">
    <div className="pf-history-tools">
      <strong>{result.loading ? t('client.projectBrowser.loading') : summary}</strong>
      {total > 0 && <>
        <button type="button" aria-label={t('client.projectBrowser.previous')} disabled={busy}
          onClick={() => model.select((current + total - 1) % total)}><ChevronUp size={16} /></button>
        <button type="button" aria-label={t('client.projectBrowser.next')} disabled={busy}
          onClick={() => model.select((current + 1) % total)}><ChevronDown size={16} /></button>
        {original && <button type="button" title={t('client.gitTimeline.copySource')}
          aria-label={t('client.gitTimeline.copySource')} onClick={() => void copy()}><Copy size={15} /></button>}
        {!readOnly && <button type="button" title={t('client.gitTimeline.discardHint')}
          disabled={busy} onClick={() => void model.revert()}>
          <Undo2 size={15} />{t('client.gitTimeline.discardChunk')}</button>}
      </>}
      <button type="button" disabled={busy} aria-label={t('client.projectBrowser.close')} onClick={model.toggle}>
        <X size={15} /></button>
    </div>
    {notice && <span role="status">{notice}</span>}
    {(model.error || result.error) && <p className="pf-feedback" role="alert">
      {model.error || remoteErrorText(result.error)}
      <button type="button" onClick={result.retry}>{t('client.terminal.retry')}</button>
    </p>}
    {total > 0 && <pre tabIndex={0} aria-label={t('client.gitTimeline.original')} className="pf-previous-code">
      {original || t('client.gitTimeline.addedLines')}</pre>}
  </div>;
}
