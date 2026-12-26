import { forwardRef, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, FolderOpen, Plus } from 'lucide-react';
import { presentationAccept } from '../file-preview/office/format';
import type { OfficeFrameLoader } from '../file-preview/office/OfficePreview';
import { PresentationEditor } from '../file-preview/office/PresentationEditor';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../localization/interfaceLanguage';
import { displayText as t } from '../localization/messages';
import { BrowserFullscreenButton, BrowserFullscreenContext, useBrowserFullscreen }
  from '../project-browser/browserFullscreen';
import { presentationIssue, presentationMiB, type OpenPresentation } from './files';
import './presentation.css';

interface Props {
  active: boolean;
  mobile: boolean;
  fontSize?: number;
  fontScale?: number;
  initial?: OpenPresentation;
  loadFrame: OfficeFrameLoader;
  pick?(): Promise<File | undefined>;
  saveCopy(name: string, bytes: Uint8Array): Promise<boolean>;
  onBack(): void;
  onEditingChange?(editing: boolean): void;
  onDirtyChange?(dirty: boolean): void;
}

export interface PresentationHandle { back(): void }

function Welcome({ open, pick, create }: {
  open(file: File): void; pick?: Props['pick']; create(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function accept(file?: File) {
    if (!file) return;
    const issue = presentationIssue(file);
    if (issue) setError(issue);
    else open(file);
  }
  async function choose() {
    setError('');
    if (!pick) return input.current?.click();
    setBusy(true);
    try { accept(await pick()); }
    catch (error) {
      setError(error instanceof Error && error.message === 'client.presentations.tooLarge'
        ? error.message : 'client.presentations.invalid');
    } finally { setBusy(false); }
  }
  return <div className="presentation-welcome" aria-busy={busy}>
    <div className="presentation-start">
      <div className="presentation-cover" aria-hidden="true"><span /></div>
      <h1>{t('client.presentations.title')}</h1>
      <p>{t('client.presentations.hint')}</p>
      <div className="presentation-actions">
        <button type="button" className="presentation-open" disabled={busy} onClick={choose}>
          <FolderOpen aria-hidden="true" />{t('client.presentations.open')}
        </button>
        <button type="button" disabled={busy} onClick={create}>
          <Plus aria-hidden="true" />{t('client.presentations.new')}
        </button>
      </div>
      {!pick && <input ref={input} hidden type="file" accept={presentationAccept} onChange={event => {
        accept(event.currentTarget.files?.[0]);
        event.currentTarget.value = '';
      }} />}
      {error && <p role="alert">{t(error, { size: presentationMiB })}</p>}
    </div>
  </div>;
}

function DiscardChanges({ cancel, discard }: { cancel(): void; discard(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, []);
  return <dialog ref={dialog} aria-label={t('client.presentations.discard')} onCancel={cancel}>
    <h2>{t('client.presentations.discard')}</h2>
    <p>{t('client.presentations.discardHint')}</p>
    <div className="presentation-actions">
      <button type="button" onClick={cancel}>{t('client.projectExplorer.cancel')}</button>
      <button className="presentation-discard" type="button" onClick={discard}>
        {t('client.presentations.discardAction')}
      </button>
    </div>
  </dialog>;
}

function useUnloadWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

export const PresentationWorkspace = forwardRef<PresentationHandle, Props>(function PresentationWorkspace(props, ref) {
  const { active, initial, mobile, onBack, onEditingChange, onDirtyChange } = props;
  useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  const [current, setCurrent] = useState(initial);
  const [name, setName] = useState(initial?.name ?? '');
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const expanded = useBrowserFullscreen({ host, visible: active && !!current && !mobile });
  useUnloadWarning(dirty || saving);
  useEffect(() => { onDirtyChange?.(dirty || saving); }, [dirty, saving, onDirtyChange]);
  useEffect(() => { onEditingChange?.(!!current); }, [current, onEditingChange]);
  useEffect(() => { if (!active) setConfirm(false); }, [active]);
  function open(deck: OpenPresentation) {
    setCurrent(deck);
    setName(deck.name);
  }
  function leave() {
    setConfirm(false);
    setDirty(false);
    if (!current || initial) onBack();
    else setCurrent(undefined);
  }
  function back() {
    if (saving) return;
    if (confirm) return setConfirm(false);
    if (dirty) return setConfirm(true);
    leave();
  }
  useImperativeHandle(ref, () => ({ back }));
  async function save(bytes: Uint8Array) {
    if (!current || saving) return false;
    setSaving(true);
    try { return await props.saveCopy(name.trim() || current.name, bytes); }
    finally { setSaving(false); }
  }
  const backLabel = t(current ? 'client.mobile.back' : 'client.discovery.back');
  return <div ref={host} role="region" aria-label={t('client.presentations.title')} hidden={!active}
    className="presentation-page" data-open={current ? '' : undefined} data-mobile={mobile}
    data-fullscreen={expanded.active} style={{ fontSize: props.fontSize }}
    onKeyDown={event => {
      if (event.key === 'Escape' && expanded.active && !confirm) expanded.exit();
    }}>
    <div className="presentation-bar">
      <button type="button" disabled={saving} aria-label={backLabel} onClick={back} title={backLabel}>
        <ChevronLeft aria-hidden="true" />{!current && t('client.discovery.title')}
      </button>
      {current && <>
        <input aria-label={t('client.presentations.name')} type="text" value={name} placeholder={current.name}
          disabled={saving} onChange={event => setName(event.currentTarget.value)} maxLength={255}
          onBlur={() => { if (!name.trim()) setName(current.name); }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
          }}
        />
        {dirty && <span role="status">{t('client.presentations.unsaved')}</span>}
        {!mobile && <BrowserFullscreenContext.Provider value={expanded}>
          <BrowserFullscreenButton t={t} />
        </BrowserFullscreenContext.Provider>}
      </>}
    </div>
    {current ? <PresentationEditor name={current.name} file={current.file} key={current.name}
      loadFrame={props.loadFrame} active={active} fontScale={props.fontScale} onDirty={setDirty}
      onSave={save} saveCopy />
      : <Welcome pick={props.pick} open={file => open({ name: file.name, file })} create={() =>
        open({ name: t('client.presentations.untitled') + '.pptx', file: null })} />}
    {active && confirm && <DiscardChanges cancel={() => setConfirm(false)} discard={leave} />}
  </div>;
});
