import { Button, Input, Segmented, Typography } from 'antd';
import { useRef, useState } from 'react';
import { GitIcon } from '../views/GitIcon';
import { Confirm, Feedback, PatchView } from './Controls';
import { label, selectedFiles, useQuery, type SectionProps } from './model';
import { useGitHost } from './host';

export function Patches({ read, write, selected, changes, disabled, selection }: SectionProps) {
  const host = useGitHost();
  const [mode, setMode] = useState<'export' | 'import'>(selected.length ? 'export' : 'import');
  const [text, setText] = useState('');
  const [checked, setChecked] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const current = useRef(0);
  const patch = useQuery(read, mode === 'export' && selected.length && changes.head
    ? { action: 'patch', head: changes.head, files: selectedFiles(selected), selection } : undefined, 'diff');
  const preview = useQuery(read, mode === 'import' && checked && checked === text
    ? { action: 'patchCheck', patch: checked } : undefined, 'checked');
  const change = (content: string) => {
    current.current++;
    setText(content); setChecked(''); setError('');
  };
  const open = async (file: File) => {
    const token = ++current.current;
    if (file.size > 2 * 1024 * 1024) { change(''); setError(label('tooLarge')); return; }
    try {
      const data = await file.arrayBuffer();
      if (token === current.current) change(new TextDecoder('utf-8', { fatal: true }).decode(data));
    } catch {
      if (token === current.current) { change(''); setError(label('patchInvalid')); }
    }
  };
  const pick = async () => {
    if (!host.loadPatch) { input.current?.click(); return; }
    const token = ++current.current;
    try {
      const content = await host.loadPatch();
      if (content !== null && token === current.current) change(content);
    } catch {
      if (token === current.current) setError(label('patchInvalid'));
    }
  };
  const apply = async () => {
    if (!preview.data || checked !== text) return;
    if (await write({ action: 'applyPatch', input: { patch: checked, version: preview.data.version } })) change('');
  };
  return <div className="git-tools-stack">
    <div><Segmented value={mode} onChange={value => setMode(value as typeof mode)}
      options={[{ label: label('export'), value: 'export' }, { label: label('import'), value: 'import' }]} /></div>
    {mode === 'export' ? <>
      {!selected.length || !changes.head ? <Typography.Text>{label('pickFirst')}</Typography.Text> : null}
      <Feedback {...patch} retry={patch.refresh} />
      {patch.data && <PatchView text={patch.data.text} exportable />}
    </> : <>
      <div className="git-tools-row">
        <input ref={input} hidden type="file" accept=".patch,.diff,text/x-patch,text/plain" onChange={event => {
          const file = event.target.files?.[0];
          if (file) void open(file);
          event.target.value = '';
        }} />
        <Button icon={<GitIcon name="importFile" size={14} />} onClick={() => void pick()}>{label('loadFile')}</Button>
      </div>
      <Input.TextArea value={text} rows={7} className="git-tools-code" aria-label={label('paste')}
        placeholder={label('paste')} onChange={event => change(event.target.value)} disabled={disabled} />
      <Feedback error={error || preview.error} loading={preview.loading} retry={preview.error ? preview.refresh : undefined} />
      {preview.data && <ul className="git-extra-list git-tools-scroll">
        {preview.data.paths.map(path => <li className="git-extra-item" key={path}>{path}</li>)}</ul>}
      <div className="git-tools-row">
        <Button disabled={!text.trim() || disabled} onClick={() => setChecked(text)}>{label('preview')}</Button>
        <Confirm primary disabled={!preview.data || disabled} onConfirm={apply}
          prompt={label('restoreConfirm')}>{label('apply')}</Confirm>
      </div>
    </>}
  </div>;
}
