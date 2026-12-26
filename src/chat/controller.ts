import type { AuthSession } from '../types';
import { ChatController as SharedController } from '../../vendor/shared/remote-chat/client/controller';
import { MobileChatConnection } from './connection';
import { SqliteHistoryStore } from './offline/store';
import { createHistoryPreparer } from './historyPreparation';
import { AsyncHistoryVersionCache } from '../../vendor/shared/remote-chat/client/historyPreparation';
import { Platform } from 'react-native';
import { createPreviewDownloads } from '../downloads/previews';
import { downloadOwner } from '../downloads/manager';
import { createIosPreviewDownloads } from '../downloads/iosPreviews';
import { createNativeSshProfiles } from '../api/sshProfiles';
import { nativeDirectoryStorage } from './offline/directory';
import { chatStorageId } from '../../vendor/shared/remote-chat/devices';
import type { ChatTarget } from '../../vendor/shared/remote-chat/useChatTarget';

export class ChatController extends SharedController {
  constructor(session: AuthSession, deviceId: string, { phone, drafts, documentChat }: ChatTarget = {}) {
    const prepare = createHistoryPreparer();
    const storageId = chatStorageId(deviceId, phone);
    super((events) => new MobileChatConnection({ session, deviceId, documentChat, ...events }),
      documentChat ? undefined : new SqliteHistoryStore(session, storageId, prepare),
      prepare ? new AsyncHistoryVersionCache(prepare) : undefined,
      { sshProfiles: createNativeSshProfiles(session), drafts });
    this.setPhone(phone);
    this.documentChat = !!documentChat;
    if (!documentChat) this.directoryStorage = nativeDirectoryStorage(session, storageId);
    this.compactDirectory = true;
    this.deferToolDetails = true;
    this.deferProcessDetails = true;
    if (Platform.OS === 'android') {
      this.previewDownloads = createPreviewDownloads({ owner: downloadOwner(session), deviceId });
    } else this.previewDownloads = createIosPreviewDownloads(this, { owner: downloadOwner(session), deviceId });
  }
}
