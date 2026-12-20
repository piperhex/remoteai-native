import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { draftField, useScopedDraft } from '../../vendor/shared/chat/useScopedDraft';
import { appendDownloadedFile } from '../../vendor/shared/chat/DownloadedFileContext';
import * as DocumentPicker from 'expo-document-picker';
import { readAsStringAsync, EncodingType } from 'expo-file-system';
import { Buffer } from 'buffer';
import type { AttachmentReference, ComposerPlugin } from '../../vendor/shared/conversation/attachmentTypes';
import { remoteAttachments } from '../../vendor/shared/remote-chat/composerAttachments';
import { checkFileUploadSize, UploadPolicyError } from '../../vendor/shared/remote-chat/policy';
import type { ConnectionMode } from '../../vendor/shared/remote-chat/protocol';

let pasteSequence = 0;

/** Validators may localize their copy when thrown, so trust it by type rather than by wording. */
export function attachmentErrorMessage(cause: unknown) {
  return cause instanceof UploadPolicyError ? cause.message : t("client.chat.couldNotAddTheFilePleaseChooseItAgain");
}

const attachmentDraft = draftField<AttachmentReference[]>(() => []);

export function useComposerAttachments({ threadId, sending }: { threadId: string | null; sending: boolean }) {
  const [items, setItems] = useScopedDraft(threadId, attachmentDraft, sending);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picking = useRef(false);
  const mounted = useRef(true);
  const generation = useRef(0);
  const scope = useRef(threadId);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current += 1; }; }, []);
  useEffect(() => {
    if (scope.current === threadId) return;
    const creating = scope.current === null && sending;
    scope.current = threadId;
    if (creating) return;
    generation.current += 1;
    setError('');
  }, [threadId, sending]);
  const pick = async () => {
    if (picking.current || sending) return;
    const current = generation.current;
    picking.current = true; setBusy(true); setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (result.canceled || current !== generation.current) return;
      const additions: AttachmentReference[] = [];
      for (const asset of result.assets) {
        if (current !== generation.current) return;
        if (asset.size !== undefined) checkFileUploadSize(asset.size);
        const data = await readAsStringAsync(asset.uri, { encoding: EncodingType.Base64 });
        additions.push({ kind: 'file', name: asset.name, path: '', data });
        remoteAttachments([...items, ...additions]);
      }
      if (current === generation.current) setItems((existing) => [...existing, ...additions]);
    } catch (cause) {
      if (current === generation.current) setError(attachmentErrorMessage(cause));
    } finally { picking.current = false; if (mounted.current) setBusy(false); }
  };
  const add = (item: AttachmentReference) => {
    if (sending || picking.current) return false;
    try {
      setItems(remoteAttachments([...items.filter((entry) => entry.path !== item.path), item])); setError('');
      return true;
    } catch { setError(t("client.chat.eachMessageCanHaveUpTo8AttachmentsOrConversation")); return false; }
  };
  const addDownloadedFile = (file: AttachmentReference, mode: ConnectionMode) => {
    setItems(existing => appendDownloadedFile(existing, file, mode));
    setError('');
  };
  const addPastedText = (text: string, mode?: ConnectionMode) => {
    try {
      checkFileUploadSize(Buffer.byteLength(text, 'utf8'), mode);
      const name = `pasted-text-${Date.now()}-${++pasteSequence}.txt`;
      const data = Buffer.from(text, 'utf8').toString('base64');
      const file: AttachmentReference = { kind: 'file', path: '', name, data };
      setItems(existing => remoteAttachments([...existing, file], mode));
      setError('');
    } catch (cause) { setError(attachmentErrorMessage(cause)); }
  };
  return { items, busy, error, pick, add, addDownloadedFile, addPastedText,
    addPlugin: (plugin: ComposerPlugin) => add({ kind: 'plugin', name: plugin.interface?.displayName || plugin.name,
      path: `plugin://${plugin.id}` }), restore: setItems,
    remove: (item: AttachmentReference) => setItems((current) => current.filter((entry) => entry !== item)),
    clearSubmitted: (submitted: AttachmentReference[]) =>
      setItems((current) => current.filter((entry) => !submitted.includes(entry))) };
}
