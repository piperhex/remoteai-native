import { useRef, useState } from 'react';
import { visibleUserContent } from '../../chat/conversationContext';
import { lastUserMessage } from '../../chat/latestUserMessage';
import { queuedMessageText } from '../../conversation/queuedMessageDraft';
import type { ComposerText } from '../../conversation/types';
import type { EditMessage } from '../../conversation/editMessage';
import { questionMessageText } from './asyncQuestions';
import { canEditRemoteMessage } from './messageEdit';
import { draftSkills, editSkillDraft } from './skillDraft';
import type { ChatState, Item } from './types';
import type { ToolDetailsLoader } from '../../chat/useDeferredDetails';

export function mobileEditTarget(state: ChatState, active: boolean,
  cliEditor?: import('../../cli-gui/sessionActions').CliMessageEditor) {
  if (cliEditor) return { ...cliEditor.target, disabled: !active || cliEditor.disabled };
  const thread = state.selected;
  if (!thread || state.olderView) return;
  const last = lastUserMessage({ turns: thread.turns ?? [] });
  if (!last) return;
  return { threadId: thread.id, turnId: last.turnId, itemId: last.item.id,
    disabled: !active || !!last.item.localEcho || !canEditRemoteMessage(state) };
}

export interface MobileMessageProps {
  item: Item;
  target?: NonNullable<ReturnType<typeof mobileEditTarget>>;
  submit: EditMessage;
  load: ToolDetailsLoader;
}

export function useMobileMessageEdit({ item, target, submit, load }: MobileMessageProps) {
  const [draft, setDraft] = useState<ComposerText | null>(null);
  const [source, setSource] = useState<Item>();
  const [pending, setPending] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const inFlight = useRef(false);
  const read = async () => {
    if (!item.deferredBody) return item;
    if (!item.detailsRef) throw new Error('Missing history item reference');
    return (await load(item.detailsRef)).item;
  };
  const cancel = () => { setDraft(null); setSource(undefined); };
  const start = async () => {
    if (!target || target.disabled || inFlight.current) return;
    inFlight.current = true;
    setPending(true); setLoadFailed(false);
    try {
      const full = await read();
      const skills = visibleUserContent(full.content).flatMap(part =>
        part.type === 'skill' && part.path ? [{ name: part.name ?? '', path: part.path }] : []);
      setSource(full);
      setDraft(queuedMessageText({ text: questionMessageText(full), skills, images: [] }));
    } catch { setLoadFailed(true); }
    finally { inFlight.current = false; setPending(false); }
  };
  const send = async () => {
    if (!target || target.disabled || !draft?.text.trim() || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const { threadId, turnId, itemId } = target;
      if (await submit({ threadId, turnId, itemId, text: draft.text, skills: draftSkills(draft) })) cancel();
    } finally { inFlight.current = false; setPending(false); }
  };
  return { draft: target && draft, source, start, send, cancel, pending, loadFailed,
    disabled: !target || target.disabled || pending,
    setText: (text: string) => setDraft(current => current && editSkillDraft(current, text)),
    copyText: item.deferredBody ? async () => questionMessageText(await read()) : undefined };
}
