import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { goToNextChunk, goToPreviousChunk, MergeView, unifiedMergeView } from '@codemirror/merge';
import { Compartment, EditorState, Text } from '@codemirror/state';
import { EditorView, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { useLayoutEffect, useRef } from 'react';
import { editorHighlighting, editorLanguage } from '../../project-browser/editorSetup';
import { t } from '../../localization/browserClient';
import type { SourceDraft } from '../staging/sourceDraft';
import type { InlineEdit } from '../staging/useSourceEdit';
import { Tool } from './DiffDialog';
import { DiffHeadings } from './DiffViewer';
import type { useViewOptions } from './DiffToolbar';
import './currentVersion.less';

interface Props extends ReturnType<typeof useViewOptions> {
  draft: SourceDraft;
  point: InlineEdit;
  path: string;
}

function editableSource(draft: SourceDraft) {
  return [
    history(), highlightActiveLineGutter(),
    keymap.of([
      { key: 'Mod-s', run: () => { void draft.flush(true); return true; } },
      { key: 'F7', run: goToNextChunk, shift: goToPreviousChunk, preventDefault: true },
      ...defaultKeymap, ...historyKeymap, indentWithTab,
    ]),
    EditorView.domEventHandlers({
      compositionstart: () => { draft.composition(true); },
      compositionend: () => { draft.composition(false); },
      blur: () => { if (draft.dirty) void draft.flush(); },
    }),
    EditorView.updateListener.of(update => {
      if (update.docChanged) draft.update(update.state.doc.sliceString(0, undefined, draft.newline));
    }),
  ];
}

function createEditor(parent: HTMLElement, { point, draft, view }: Props) {
  const language = new Compartment();
  const wrap = new Compartment();
  const shared = [lineNumbers(), wrap.of(view.wrap ? EditorView.lineWrapping : []), language.of([])];
  const doc = Text.of(draft.file.text.split(draft.newline));
  const line = doc.line(Math.min(point.line, doc.lines));
  const anchor = Math.min(line.to, line.from + point.column);
  const extensions = [
    ...shared, editableSource(draft),
    EditorView.contentAttributes.of({
      'aria-label': t('client.gitTimeline.workspace'), spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off',
    }),
  ];
  const options = { highlightChanges: view.words, gutter: false, diffConfig: { scanLimit: 500, timeout: 50 } };
  const b = { doc, selection: { anchor }, extensions };
  const merge = point.split ? new MergeView({
    ...options, parent, b,
    a: { doc: point.original, extensions: [
      ...shared, EditorState.readOnly.of(true), EditorView.editable.of(false),
      EditorView.contentAttributes.of({ 'aria-label': point.base, 'aria-readonly': 'true', tabindex: '0' }),
    ] },
  }) : undefined;
  const editor = merge?.b ?? new EditorView({
    parent, ...b, extensions: [...extensions, unifiedMergeView({
      ...options, original: point.original, mergeControls: false,
    })],
  });
  const editors = merge ? [merge.a, editor] : [editor];
  const scroll = merge?.dom ?? editor.scrollDOM;
  scroll.classList.add('git-tools-scroll');
  editor.focus();
  const height = parseFloat(getComputedStyle(parent).lineHeight);
  const nearTop = line.number * height < parent.clientHeight;
  const yMargin = Math.max(0, Math.min(point.top ?? height * 3, parent.clientHeight - height));
  const placement = nearTop ? { yMargin: 0 } : { y: 'start' as const, yMargin };
  editor.dispatch({ effects: EditorView.scrollIntoView(anchor, placement) });
  return { editor, editors, language, wrap, destroy: () => (merge ?? editor).destroy() };
}

export function CurrentVersion(props: Props) {
  const { point, path, view, change } = props;
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof createEditor>>();
  useLayoutEffect(() => {
    const current = instance.current = createEditor(host.current!, props);
    const syntax = editorLanguage(path);
    if (syntax) void syntax.load().then(support => {
      if (instance.current !== current) return;
      for (const editor of current.editors) {
        editor.dispatch({ effects: current.language.reconfigure([editorHighlighting, support]) });
      }
    }).catch(() => { /* The document remains editable without a grammar. */ });
    return () => { instance.current = undefined; current.destroy(); };
    // The open draft owns the history and selection, including across save acknowledgements.
  }, [props.draft]);
  useLayoutEffect(() => {
    const current = instance.current;
    if (!current) return;
    for (const editor of current.editors) {
      editor.dispatch({ effects: current.wrap.reconfigure(view.wrap ? EditorView.lineWrapping : []) });
    }
  }, [view.wrap]);
  const move = (forward: boolean) => {
    const editor = instance.current?.editor;
    if (!editor) return;
    (forward ? goToNextChunk : goToPreviousChunk)(editor);
    editor.focus();
  };
  return <>
    <div className="git-diff-toolbar">
      <Tool icon="moveUp" label={t('client.gitStaging.previousHunk')} shortcut="Shift+F7" run={() => move(false)} />
      <Tool icon="moveDown" label={t('client.gitStaging.nextHunk')} shortcut="F7" run={() => move(true)} />
      <i />
      <Tool icon="wrap" label={t('client.projectBrowser.wrapLines')} active={view.wrap}
        run={() => change({ wrap: !view.wrap })} />
    </div>
    <DiffHeadings labels={[point.base, t('client.gitTimeline.workspace')]} split={point.split} editing />
    <div ref={host} className="git-diff-edit" data-split={point.split} />
  </>;
}
