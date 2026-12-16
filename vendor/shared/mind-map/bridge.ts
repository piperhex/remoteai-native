import type { MapFile, MapTopic } from './model';
import type { MapController } from './controller';
import { exportedFile, pastedImage, type ExportFile, type PickRequest, type SendEditor } from './editorFiles';
import type { MapVoice } from './voice';
import { previewMime } from './thumbnail';
import { exportErrorKey } from './exportDownloads';

export interface EditorActions {
  ready(): void;
  back(cover?: unknown): void;
  pick(request: PickRequest): void | Promise<void>;
  open(file: MapFile): Promise<void>;
  download(file: ExportFile): Promise<void>;
  thumbnail(file: MapFile, mime: string): Promise<string | Blob | null>;
  viewImage?(id: string, file: MapFile): void;
  send: SendEditor;
  link(url: string): Promise<unknown>;
  copy(text: string): Promise<unknown>;
  voice: Pick<MapVoice, 'start' | 'stop' | 'cancel'>;
}

// A native host can update its shared snapshot while it still pins the single-tree editor.
type TreeActions = Pick<EditorActions, 'ready' | 'back' | 'open' | 'thumbnail'> & {
  attach(id: string): Promise<void>;
  preview(data: { type: 'preview'; hash: string; url: string | null }): void;
};
type HostActions = TreeActions | EditorActions;
type Message = Record<string, unknown>;

async function attachment(controller: MapController, message: Message, actions: HostActions) {
  const { id, kind, type, hash, name } = message;
  if (typeof id !== 'string') return;
  const topic = controller.topic(id);
  if (type === 'pasteImage') {
    if (!topic || !('pick' in actions)) return;
    const { name, mime, bytes } = pastedImage(message.data, controller.fileLimit);
    await controller.attach(id, { name, mime, size: bytes.length }, bytes);
    return;
  }
  if (type === 'attach') {
    if (!topic) return;
    if ('attach' in actions) return actions.attach(id);
    await actions.pick({ id, kind: kind === 'image' || kind === 'audio' ? kind : 'file' });
    return;
  }
  const file = topic?.files?.find(item => item.hash === hash && item.name === name);
  if (type === 'viewImage') {
    if (file && previewMime(file) && 'viewImage' in actions) actions.viewImage?.(id, file);
  } else if (type === 'open') {
    if (file) await actions.open(file);
  } else if (typeof hash === 'string') {
    const mime = file && previewMime(file);
    const url = file && mime ? await actions.thumbnail(file, mime).catch(() => null) : null;
    const result = { type: 'preview' as const, hash, url };
    if ('preview' in actions) actions.preview({ ...result, url: typeof url === 'string' ? url : null });
    else actions.send(result);
  }
}

async function transfer(message: Message, actions: EditorActions) {
  try {
    if (message.type === 'download') {
      await actions.download(exportedFile(message));
      actions.send({ type: 'hint', key: 'exported' });
    } else if (message.type === 'importXmind') {
      await actions.pick({ kind: 'xmind', id: '' });
    } else if (typeof message.text === 'string' && message.text.length <= 2 * 1024 * 1024) {
      await actions.copy(message.text);
      actions.send({ type: 'hint', key: 'copied' });
    }
  } catch (error) {
    actions.send({ type: 'hint', key: message.type === 'copyOutline' ? 'copyFailed' : exportErrorKey(error) });
  }
}

function edit(controller: MapController, data: Message) {
  if ('book' in data && typeof data.active === 'string') controller.editBook(data.book, data.active);
  else if ('tree' in data && !('book' in controller.editorDocument)) controller.edit(data.tree as MapTopic);
  else throw new Error('client.mindMap.invalid');
}

async function workbookAction(controller: MapController, data: Message, actions: EditorActions) {
  const id = typeof data.id === 'string' ? data.id : '';
  switch (data.type) {
    case 'activate': controller.activate(id); break;
    case 'inventory': await controller.inventory(); break;
    case 'record': await actions.voice.start(id); break;
    case 'stop': actions.voice.stop(); break;
    case 'cancelAudio': actions.voice.cancel(); break;
    case 'link': {
      const url = controller.link(id);
      if (url && url === data.url) await actions.link(url);
      else actions.send({ type: 'hint', key: 'linkMissing' });
      break;
    }
    case 'copyOutline': case 'importXmind': case 'download': await transfer(data, actions); break;
  }
}

function back(controller: MapController, data: Message, actions: HostActions) {
  // Blurring an input and pressing Back can post an edit and navigation before the editor sees a save failure.
  if (!controller.file.id || controller.state.status !== 'saveError' || !('send' in actions)) {
    return actions.back(data.cover);
  }
  if (data.discard !== true) return actions.send({ type: 'confirmLeave' });
  controller.discardFailedEdit();
  actions.back();
}

export async function handleEditor(controller: MapController, message: unknown, actions: HostActions) {
  if (!message || typeof message !== 'object' || !('type' in message)) return;
  const data = message as Message;
  try {
    switch (data.type) {
      case 'ready': actions.ready(); break;
      case 'back': back(controller, data, actions); break;
      case 'sync': await controller.refresh(); break;
      case 'keep': case 'accept': controller.resolve(data.type === 'keep'); break;
      case 'edit': edit(controller, data); break;
      case 'attach': case 'open': case 'preview': case 'pasteImage': case 'viewImage':
        await attachment(controller, data, actions); break;
      default: if ('send' in actions) await workbookAction(controller, data, actions);
    }
  } catch (error) { controller.report(error, data.type === 'edit'); }
}
