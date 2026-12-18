import { displayText } from '../localization/messages';
import { boardAttachmentPattern } from '../lounge/attachments';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { ReplicaLibrary } from '../replicas/library';
import type { ReplicaFormat, ReplicaOptions, ReplicaRecord } from '../replicas/model';
import { emptyScene, isBoardScene } from './scene';

export const boardsPath = '/api/v1/boards';
export type BoardBody = { scene: string };
export type BoardRecord = ReplicaRecord<BoardBody>;
export interface BoardOptions extends ReplicaOptions<BoardBody> {
  peers: Pick<LoungeAttachmentManager, 'openReader' | 'bindBoardSource'>;
}

export const boardFormat: ReplicaFormat<BoardBody> = {
  kind: 'boards', idPattern: boardAttachmentPattern,
  versionId: (id, key) => `board-${id}-${key}`,
  invalid: 'client.boards.invalid',
  empty: { scene: emptyScene },
  serialize: copy => copy.scene,
  parse(scene) {
    if (!isBoardScene(scene)) throw new Error('client.boards.invalid');
    return { scene };
  },
  title: title => title.trim() || displayText('client.boards.untitled'),
  conflictTitle: title => displayText('client.boards.conflictTitle', { title }),
};

export class BoardLibrary extends ReplicaLibrary<BoardBody, BoardOptions> {
  constructor(options: BoardOptions) {
    super(options, boardFormat, source => options.peers.bindBoardSource(source));
  }

  rename(title: string) { this.update(title); }

  changeScene(scene: string) {
    if (!isBoardScene(scene)) { this.notify('invalid'); return; }
    this.update(undefined, { scene });
  }
}
