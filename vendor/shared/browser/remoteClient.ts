import type { ChatController } from '../remote-chat/client/controller';
import { browserEvent, type BrowserClient } from './automation';

export function remoteBrowserClient(controller: ChatController): BrowserClient {
  return { native: false, watch: controller.watchGuiTool,
    browseFiles: controller.loadProjectDirectories,
    request: request => controller.guiTools.browser(request),
    subscribe: async callback => controller.subscribeEvents(event => {
      const browser = browserEvent(event); if (browser) callback(browser);
    }),
  };
}
