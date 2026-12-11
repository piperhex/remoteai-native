import { fromByteArray } from 'base64-js';
import { cleanTree, topics, type MapFile } from './model';
import type { MapController } from './controller';

interface Actions {
  ready(): void; back(): void; attach(id: string): Promise<void>; open(file: MapFile): Promise<void>;
  preview(data: { type: 'preview'; hash: string; url: string }): void;
}
export async function handleEditor(controller: MapController, message: unknown, actions: Actions) {
  if (!message || typeof message !== 'object' || !('type' in message)) return;
  try {
    switch (message.type) {
      case 'ready': actions.ready(); break;
      case 'back': actions.back(); break;
      case 'sync': await controller.open(); break;
      case 'keep': case 'accept': controller.resolve(message.type === 'keep'); break;
      case 'edit':
        if ('tree' in message) controller.edit(cleanTree(message.tree as Parameters<typeof cleanTree>[0]));
        break;
      case 'attach':
        if ('id' in message && typeof message.id === 'string') await actions.attach(message.id);
        break;
      case 'preview': case 'open': {
        if (!('id' in message) || !('hash' in message) || !('name' in message)) break;
        const node = topics(controller.tree).find(topic => topic.id === message.id);
        const file = node?.files?.find(item => item.hash === message.hash && item.name === message.name);
        if (!file) break;
        if (message.type === 'open') await actions.open(file);
        else if (/^image\/(jpeg|png|gif|webp)$/.test(file.mime) && file.size <= 2 * 1024 * 1024) {
          const bytes = await controller.options.assets.read(file.hash);
          if (bytes) actions.preview({ type:'preview', hash:file.hash, url:'data:' + file.mime + ';base64,' + fromByteArray(bytes) });
        }
      }
    }
  } catch (error) { controller.report(error); }
}
