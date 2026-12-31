import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChatImageError, MAX_CHAT_IMAGES, type DraftImage } from '../../remote-chat/attachments';
import { displayText, type MessageKey } from '../../localization/messages';
import type { SideChatOptions } from './protocol';
import { sideChatAccess, sideChatModel, type SideChatSession } from './session';

type Page = 'chat' | 'history';
export type SideChatView = SideChatOptions & { session: SideChatSession; visible: boolean; activation?: number };
export type SideChatControls = ReturnType<typeof useSideChat>;

/** All three renderers use the same draft, catalog, turn and navigation rules. */
export function useSideChat(props: SideChatView) {
  const { session, visible, parentId, connected, activation, models = [], enhanced = true } = props;
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  const [page, setPage] = useState<Page>('chat');
  const [imageIssue, setImageIssue] = useState('');
  const [picking, setPicking] = useState(false);
  const [dictating, setDictating] = useState(false);
  const pending = useRef(false);
  const { messages, loading, sending, stopping, issue, entries, unavailable, images } = state;
  const sideId = messages?.thread.id;
  const enabled = Boolean(connected && parentId && !unavailable);
  const busy = loading || sending || stopping || picking;
  const running = Boolean(messages?.activeTurn);
  const { selection, modelIssue } = sideChatModel(props, state.selection);
  const access = sideChatAccess(props, state.access);
  const canChooseModel = enabled && enhanced && !busy;
  const canChooseAccess = canChooseModel && !!access;
  const title = entries.find(entry => entry.id === sideId)?.name || messages?.thread.preview;
  const canSend = enabled && !busy && !dictating && !running && !modelIssue && Boolean(state.draft.trim() || images.length)
    && (enhanced || !images.length);
  const canPick = enabled && enhanced && !busy && images.length < MAX_CHAT_IMAGES;
  const hint: MessageKey = !parentId ? 'client.sideChat.needsParent'
    : unavailable ? 'client.sideChat.unsupported' : 'client.sideChat.hint';
  const problem: MessageKey | undefined = connected ? issue || modelIssue || undefined
    : 'client.desktopGuiExtras.codexDisconnectedReconnectToContinueTheConversation';

  useEffect(() => setPage('chat'), [activation, visible, session]);
  useEffect(() => setImageIssue(''), [session, sideId]);
  useEffect(() => session.release, [session]);
  useEffect(() => {
    if (visible && connected) return session.activate();
  }, [session, visible, connected]);

  const back = () => setPage('chat');
  const select = (id?: string) => {
    if (busy) return;
    back();
    void session.select(id);
  };
  const openHistory = () => { setPage('history'); void session.list(); };
  const pick = async (load: (remaining: number) => Promise<DraftImage[]>) => {
    if (pending.current || !canPick) return;
    pending.current = true;
    setPicking(true);
    setImageIssue('');
    try {
      const additions = await load(MAX_CHAT_IMAGES - images.length);
      if (session.snapshot().messages?.thread.id === sideId && additions.length) {
        session.addImages(additions, props.mode);
      }
    } catch (error) {
      setImageIssue(error instanceof ChatImageError ? displayText(error.message)
        : displayText('client.chat.couldNotReadTheImagePleaseChooseItAgain'));
    } finally {
      pending.current = false;
      setPicking(false);
    }
  };
  const send = () => {
    if (canSend && !pending.current) { setImageIssue(''); void session.send(props); }
  };
  const appendDictation = (text: string) => {
    if (visible && enabled && session.snapshot().messages?.thread.id === sideId) session.appendDictation(text);
  };
  const voice = props.dictation && {
    client: props.dictation, active: visible && enabled && !sending && page === 'chat',
    disabled: !enabled || busy, onBusyChange: setDictating, onText: appendDictation,
  };
  const removeImage = (id: string) => { setImageIssue(''); session.removeImage(id); };
  const retry = () => { void (page === 'history' ? session.list() : session.refresh()); };
  return { state, session, sideId, enabled, busy, running, page, back, select, openHistory, access, canChooseAccess, voice,
    canStart: Boolean(sideId && !busy && enabled), models, selection, canChooseModel,
    refreshModels: props.refreshModels, canSend, canPick, pick, picking, imageIssue, removeImage, send, title, hint,
    problem, retry: connected && issue === 'client.sideChat.openFailed' ? retry : undefined };
}
